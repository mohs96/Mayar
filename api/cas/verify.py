"""
Vercel Python Serverless Function: POST /api/cas/verify
Deterministic Neuro-Symbolic Math Verification Engine (SymPy).

Security hardening:
- Fail-closed authentication via constant-time `X-Miyar-Internal-Secret`
  comparison (or verified Firebase/Supabase Bearer token).
- Strict `Content-Type: application/json` check and 4096-byte body limit (413).
- In-memory sliding-window rate limit (30 req/min per caller -> 429).
- Zero `sympy.parse_expr`, zero `eval`, zero `exec`, zero untrusted `sympify`.
- Strict Python AST whitelist parser with depth, node, magnitude, exponent,
  and power-tower complexity limits.
- Execution timeout guard (<= 2.5s via SIGALRM on POSIX, bounded fallback otherwise).
- Zero Python stack traces or raw input echoing in error responses.
"""

import ast
from collections import deque
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FuturesTimeoutError
import hmac
from http.server import BaseHTTPRequestHandler
import json
import math
import os
import re
import signal
import threading
import time
from typing import Any, Deque, Dict, List, Optional, Tuple
from urllib import error as urllib_error
from urllib import request as urllib_request

try:
    import sympy as sp  # type: ignore
except ImportError:
    sp = None

MAX_PAYLOAD_BYTES = 4096
MAX_EXPR_LEN = 250
MAX_ITEMS = 20
MAX_AST_DEPTH = 12
MAX_AST_NODES = 80
MAX_NUMBER_MAGNITUDE = 1e9
MAX_EXPONENT_MAGNITUDE = 20
EVAL_TIMEOUT_SECONDS = 2.5

RATE_LIMIT_WINDOW_SECONDS = 60.0
RATE_LIMIT_MAX_REQUESTS = 30
_RATE_LIMIT_LOCK = threading.Lock()
_RATE_LIMIT_BUCKETS: Dict[str, Deque[float]] = {}

ALLOWED_VARIABLES = frozenset({
    "x", "y", "z", "t", "n", "k", "m", "a", "b", "c", "r", "theta",
})
ALLOWED_CONSTANTS = frozenset({"pi", "e", "i", "I", "E"})
ALLOWED_IDENTIFIERS = ALLOWED_VARIABLES | ALLOWED_CONSTANTS

UNARY_FUNCTIONS = frozenset({
    "sin", "cos", "tan", "sec", "csc", "cot",
    "asin", "acos", "atan",
    "sqrt", "cbrt", "log", "ln", "exp",
    "abs", "Abs", "re", "im", "conjugate", "arg",
})
BINARY_FUNCTIONS = frozenset({"atan2", "Rational"})
ALLOWED_FUNCTIONS = UNARY_FUNCTIONS | BINARY_FUNCTIONS

FORBIDDEN_SUBSTRINGS_RE = re.compile(
    r"(__|\[|\]|;|:|`|\$|@|\bimport\b|\bexec\b|\beval\b|\bopen\b|\blambda\b|"
    r"\bgetattr\b|\bsetattr\b|\bdelattr\b|\bglobals\b|\blocals\b|\bbuiltins\b|"
    r"\bclass\b|\bdef\b|\btype\b|\bobject\b|\bcompile\b|\binput\b|\bos\b|\bsys\b)",
    re.IGNORECASE,
)
BAD_DOT_RE = re.compile(r"(?:[a-zA-Z_]\s*\.|\.\s*[a-zA-Z_])")
ALLOWED_CHARS_RE = re.compile(r"^[0-9a-zA-Z\s\+\-\*/\^\(\)\.,=]+$")


class CasExpressionError(Exception):
    """Raised when an expression violates safety or complexity constraints."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class CasTimeoutError(Exception):
    """Raised when symbolic verification exceeds the allowed execution budget."""


def _build_sympy_symbols() -> Dict[str, Any]:
    if sp is None:
        return {}
    return {
        "x": sp.Symbol("x"),
        "y": sp.Symbol("y"),
        "z": sp.Symbol("z"),
        "r": sp.Symbol("r", real=True, positive=True),
        "theta": sp.Symbol("theta", real=True),
        "t": sp.Symbol("t"),
        "k": sp.Symbol("k", integer=True),
        "n": sp.Symbol("n", integer=True),
        "m": sp.Symbol("m", integer=True),
        "a": sp.Symbol("a"),
        "b": sp.Symbol("b"),
        "c": sp.Symbol("c"),
        "i": sp.I,
        "I": sp.I,
        "pi": sp.pi,
        "e": sp.E,
        "E": sp.E,
    }


def _build_sympy_functions() -> Dict[str, Any]:
    if sp is None:
        return {}
    return {
        "sqrt": sp.sqrt,
        "cbrt": lambda v: sp.root(v, 3),
        "sin": sp.sin,
        "cos": sp.cos,
        "tan": sp.tan,
        "cot": sp.cot,
        "sec": sp.sec,
        "csc": sp.csc,
        "asin": sp.asin,
        "acos": sp.acos,
        "atan": sp.atan,
        "atan2": sp.atan2,
        "ln": sp.log,
        "log": sp.log,
        "exp": sp.exp,
        "Abs": sp.Abs,
        "abs": sp.Abs,
        "re": sp.re,
        "im": sp.im,
        "conjugate": sp.conjugate,
        "arg": sp.arg,
        "Rational": sp.Rational,
    }


def reset_rate_limiter_for_tests() -> None:
    """Clear in-memory sliding-window buckets (used strictly by unit tests)."""
    with _RATE_LIMIT_LOCK:
        _RATE_LIMIT_BUCKETS.clear()


def _check_rate_limit(caller_key: str) -> bool:
    now = time.monotonic()
    cutoff = now - RATE_LIMIT_WINDOW_SECONDS
    with _RATE_LIMIT_LOCK:
        bucket = _RATE_LIMIT_BUCKETS.get(caller_key)
        if bucket is None:
            bucket = deque()
            _RATE_LIMIT_BUCKETS[caller_key] = bucket
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        if len(bucket) >= RATE_LIMIT_MAX_REQUESTS:
            return False
        bucket.append(now)
        return True


def _verify_bearer_token(token: str) -> bool:
    """Fail-closed Bearer token verification against Firebase Auth or Supabase Auth."""
    if not token or len(token) < 20 or len(token) > 4096:
        return False

    firebase_api_key = (
        os.environ.get("FIREBASE_WEB_API_KEY", "").strip()
        or os.environ.get("VITE_FIREBASE_API_KEY", "").strip()
    )
    if firebase_api_key:
        try:
            url = f"https://identitytoolkit.googleapis.com/v1/accounts:lookup?key={firebase_api_key}"
            req = urllib_request.Request(
                url,
                data=json.dumps({"idToken": token}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib_request.urlopen(req, timeout=3.0) as resp:
                if resp.status == 200:
                    data = json.loads(resp.read(8192).decode("utf-8"))
                    users = data.get("users")
                    if isinstance(users, list) and len(users) > 0 and users[0].get("localId"):
                        return True
        except (urllib_error.URLError, TimeoutError, ValueError, OSError):
            pass

    supabase_url = (
        os.environ.get("SUPABASE_URL", "").strip()
        or os.environ.get("VITE_SUPABASE_URL", "").strip()
    ).rstrip("/")
    supabase_anon_key = (
        os.environ.get("SUPABASE_ANON_KEY", "").strip()
        or os.environ.get("VITE_SUPABASE_ANON_KEY", "").strip()
    )
    if supabase_url and supabase_anon_key:
        try:
            req = urllib_request.Request(
                f"{supabase_url}/auth/v1/user",
                headers={
                    "Authorization": f"Bearer {token}",
                    "apikey": supabase_anon_key,
                },
                method="GET",
            )
            with urllib_request.urlopen(req, timeout=3.0) as resp:
                if resp.status == 200:
                    data = json.loads(resp.read(8192).decode("utf-8"))
                    if isinstance(data, dict) and data.get("id"):
                        return True
        except (urllib_error.URLError, TimeoutError, ValueError, OSError):
            pass

    return False


def is_request_authorized(headers: Any) -> bool:
    """
    Fail-closed authorization check:
    1. Matches `X-Miyar-Internal-Secret` against `CAS_INTERNAL_SECRET` using
       constant-time comparison (only when env secret length >= 16).
    2. Otherwise verifies `Authorization: Bearer <token>` against configured IdP.
    """
    expected_secret = os.environ.get("CAS_INTERNAL_SECRET", "").strip()
    provided_secret = str(headers.get("X-Miyar-Internal-Secret") or "").strip()
    if len(expected_secret) >= 16 and provided_secret:
        if hmac.compare_digest(provided_secret, expected_secret):
            return True

    auth_header = str(headers.get("Authorization") or "").strip()
    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
        return _verify_bearer_token(token)

    return False


def _insert_implicit_multiplication(expr: str) -> str:
    """Insert explicit `*` only for safe math juxtaposition (e.g. `2x`, `2(x+1)`, `)x`)."""
    # Digit followed by identifier start or '('
    s = re.sub(r"(\d)\s*(?=[a-zA-Z\(])", r"\1*", expr)
    # Closing paren followed by digit, identifier, or '('
    s = re.sub(r"(\))\s*(?=[0-9a-zA-Z\(])", r"\1*", s)
    # Single-letter imaginary unit/variable followed by '(' only when not a known function name
    def _single_var_paren(match: re.Match[str]) -> str:
        ident = match.group(1)
        if ident in ALLOWED_FUNCTIONS:
            return f"{ident}("
        if len(ident) == 1 and ident in ALLOWED_IDENTIFIERS:
            return f"{ident}*("
        return match.group(0)

    s = re.sub(r"\b([a-zA-Z]+)\s*\(", _single_var_paren, s)
    return s


def _normalize_latex_ish(expr: str) -> str:
    raw = str(expr or "").strip()
    if len(raw) > MAX_EXPR_LEN:
        raise CasExpressionError("EXPRESSION_TOO_COMPLEX", "التعبير الرياضي أطول من الحد المسموح.")
    if not raw:
        raise CasExpressionError("EXPRESSION_REJECTED", "تعبير رياضي فارغ.")

    s = raw.replace("$$", "").replace("$", "").strip()
    # Reject suspicious tokens before LaTeX normalization strips backslashes or braces
    if FORBIDDEN_SUBSTRINGS_RE.search(s) or BAD_DOT_RE.search(s):
        raise CasExpressionError("EXPRESSION_REJECTED", "التعبير الرياضي يحتوي على صيغة غير مسموحة.")

    s = s.replace("−", "-").replace("–", "-").replace("×", "*").replace("÷", "/")
    s = s.replace("π", "pi").replace("θ", "theta").replace("√", "sqrt")
    s = s.replace("²", "^2").replace("³", "^3")
    s = re.sub(r"\\left|\\right", "", s)
    s = re.sub(r"\\cdot|\\times", "*", s)
    s = re.sub(r"\\div", "/", s)
    s = re.sub(r"\\pi\b", "pi", s)
    s = re.sub(r"\\theta\b", "theta", s)
    s = re.sub(r"\\(sin|cos|tan|cot|sec|csc|asin|acos|atan|ln|log|exp|arg)\b", r"\1", s)
    for _ in range(3):
        next_s = re.sub(r"\\[dt]?frac\{([^{}]+)\}\{([^{}]+)\}", r"((\1)/(\2))", s)
        if next_s == s:
            break
        s = next_s
    for _ in range(3):
        next_s = re.sub(r"\\sqrt\[([^\[\]]+)\]\{([^{}]+)\}", r"((\2)**(1/(\1)))", s)
        next_s = re.sub(r"\\sqrt\{([^{}]+)\}", r"sqrt(\1)", next_s)
        if next_s == s:
            break
        s = next_s

    if "\\" in s:
        raise CasExpressionError("EXPRESSION_REJECTED", "صيغة غير مدعومة للفحص الرمزي.")

    s = s.replace("{", "(").replace("}", ")")
    s = s.replace("^", "**")
    s = _insert_implicit_multiplication(s).strip()

    if not s:
        raise CasExpressionError("EXPRESSION_REJECTED", "تعبير رياضي فارغ.")
    if len(s) > MAX_EXPR_LEN:
        raise CasExpressionError("EXPRESSION_TOO_COMPLEX", "التعبير الرياضي أطول من الحد المسموح.")
    if FORBIDDEN_SUBSTRINGS_RE.search(s) or BAD_DOT_RE.search(s) or not ALLOWED_CHARS_RE.match(s):
        raise CasExpressionError("EXPRESSION_REJECTED", "التعبير الرياضي يحتوي على رموز غير مسموحة.")
    return s


def _contains_pow(node: ast.AST) -> bool:
    for child in ast.walk(node):
        if isinstance(child, ast.BinOp) and isinstance(child.op, ast.Pow):
            return True
    return False


def _contains_variable(node: ast.AST) -> bool:
    for child in ast.walk(node):
        if isinstance(child, ast.Name) and child.id in ALLOWED_VARIABLES:
            return True
    return False


def _try_eval_constant_number(node: ast.AST) -> Optional[float]:
    if isinstance(node, ast.Constant) and type(node.value) in (int, float):
        return float(node.value)
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
        inner = _try_eval_constant_number(node.operand)
        if inner is not None:
            return inner if isinstance(node.op, ast.UAdd) else -inner
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Div):
        num = _try_eval_constant_number(node.left)
        den = _try_eval_constant_number(node.right)
        if num is not None and den is not None and abs(den) > 1e-12:
            return num / den
    return None


def _validate_ast(tree: ast.AST) -> None:
    if not isinstance(tree, ast.Expression):
        raise CasExpressionError("EXPRESSION_REJECTED", "صيغة التعبير غير صالحة.")

    node_count = 0

    def _walk(node: ast.AST, depth: int) -> None:
        nonlocal node_count
        node_count += 1
        if node_count > MAX_AST_NODES:
            raise CasExpressionError("EXPRESSION_TOO_COMPLEX", "التعبير الرياضي معقد أكثر من الحد المسموح.")
        if depth > MAX_AST_DEPTH:
            raise CasExpressionError("EXPRESSION_TOO_COMPLEX", "عمق التعبير الرياضي يتجاوز الحد المسموح.")

        if isinstance(node, ast.Expression):
            _walk(node.body, depth + 1)
            return

        if isinstance(node, ast.Constant):
            # Explicitly reject bool, str, bytes, complex, None
            if type(node.value) not in (int, float):
                raise CasExpressionError("EXPRESSION_REJECTED", "نوع ثابت غير مسموح في التعبير الرياضي.")
            val = float(node.value)
            if not math.isfinite(val) or abs(val) > MAX_NUMBER_MAGNITUDE:
                raise CasExpressionError("EXPRESSION_TOO_COMPLEX", "قيمة رقمية تتجاوز الحد المسموح.")
            return

        if isinstance(node, ast.Name):
            if node.id not in ALLOWED_IDENTIFIERS:
                raise CasExpressionError("EXPRESSION_REJECTED", "معرّف غير مسموح في التعبير الرياضي.")
            return

        if isinstance(node, ast.UnaryOp):
            if not isinstance(node.op, (ast.UAdd, ast.USub)):
                raise CasExpressionError("EXPRESSION_REJECTED", "عامل أحادي غير مسموح.")
            _walk(node.operand, depth + 1)
            return

        if isinstance(node, ast.BinOp):
            if not isinstance(node.op, (ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Pow)):
                raise CasExpressionError("EXPRESSION_REJECTED", "عامل حسابي غير مسموح.")
            if isinstance(node.op, ast.Pow):
                # Reject nested power towers such as 9**9**9 or x**x**x
                if _contains_pow(node.right):
                    raise CasExpressionError("EXPRESSION_TOO_COMPLEX", "الأسس المتداخلة غير مسموحة.")
                exp_val = _try_eval_constant_number(node.right)
                if exp_val is not None:
                    if not math.isfinite(exp_val) or abs(exp_val) > MAX_EXPONENT_MAGNITUDE:
                        raise CasExpressionError("EXPRESSION_TOO_COMPLEX", "قيمة الأس تتجاوز الحد المسموح.")
                elif _contains_variable(node.left):
                    # Reject variable-base variable-exponent expressions such as x**x
                    raise CasExpressionError("EXPRESSION_TOO_COMPLEX", "الأسس المتغيرة المعقدة غير مسموحة.")
                if isinstance(node.left, ast.BinOp) and isinstance(node.left.op, ast.Pow):
                    if _contains_pow(node.left.left):
                        raise CasExpressionError("EXPRESSION_TOO_COMPLEX", "الأسس المتسلسلة غير مسموحة.")
            _walk(node.left, depth + 1)
            _walk(node.right, depth + 1)
            return

        if isinstance(node, ast.Call):
            if not isinstance(node.func, ast.Name) or node.func.id not in ALLOWED_FUNCTIONS:
                raise CasExpressionError("EXPRESSION_REJECTED", "استدعاء دالة غير مسموح.")
            if node.keywords:
                raise CasExpressionError("EXPRESSION_REJECTED", "وسائط الدوال المسماة غير مسموحة.")
            fn_name = node.func.id
            expected_arity = 2 if fn_name in BINARY_FUNCTIONS else 1
            if len(node.args) != expected_arity:
                raise CasExpressionError("EXPRESSION_REJECTED", "عدد وسائط الدالة غير صالح.")
            for arg in node.args:
                if isinstance(arg, ast.Starred):
                    raise CasExpressionError("EXPRESSION_REJECTED", "صيغة وسائط غير مسموحة.")
                _walk(arg, depth + 1)
            return

        raise CasExpressionError("EXPRESSION_REJECTED", "تركيب رياضي غير مسموح.")

    _walk(tree, 0)


def parse_safe_ast(raw: str) -> ast.Expression:
    """Validate and parse a mathematical expression strictly with Python's AST (no eval/parse_expr)."""
    cleaned = _normalize_latex_ish(raw)
    try:
        tree = ast.parse(cleaned, mode="eval")
    except SyntaxError as exc:
        raise CasExpressionError("EXPRESSION_REJECTED", "تعذر تحليل صيغة التعبير الرياضي.") from exc
    _validate_ast(tree)
    return tree


def _eval_ast_to_sympy(node: ast.AST, symbols: Dict[str, Any], funcs: Dict[str, Any]) -> Any:
    if isinstance(node, ast.Expression):
        return _eval_ast_to_sympy(node.body, symbols, funcs)
    if isinstance(node, ast.Constant):
        if isinstance(node.value, int):
            return sp.Integer(node.value)
        return sp.Float(str(node.value))
    if isinstance(node, ast.Name):
        return symbols[node.id]
    if isinstance(node, ast.UnaryOp):
        operand = _eval_ast_to_sympy(node.operand, symbols, funcs)
        return operand if isinstance(node.op, ast.UAdd) else -operand
    if isinstance(node, ast.BinOp):
        left = _eval_ast_to_sympy(node.left, symbols, funcs)
        right = _eval_ast_to_sympy(node.right, symbols, funcs)
        if isinstance(node.op, ast.Add):
            return left + right
        if isinstance(node.op, ast.Sub):
            return left - right
        if isinstance(node.op, ast.Mult):
            return left * right
        if isinstance(node.op, ast.Div):
            return left / right
        if isinstance(node.op, ast.Pow):
            return left ** right
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
        fn = funcs[node.func.id]
        args = [_eval_ast_to_sympy(a, symbols, funcs) for a in node.args]
        return fn(*args)
    raise CasExpressionError("EXPRESSION_REJECTED", "تركيب رياضي غير مدعوم.")


def _safe_parse_to_sympy(raw: str) -> Any:
    tree = parse_safe_ast(raw)
    if sp is None:
        raise RuntimeError("SYMPY_UNAVAILABLE")
    return _eval_ast_to_sympy(tree, _build_sympy_symbols(), _build_sympy_functions())


def _run_with_timeout(fn, timeout_seconds: float = EVAL_TIMEOUT_SECONDS):
    """Run callable within a hard timeout budget (SIGALRM on POSIX, executor fallback elsewhere)."""
    use_alarm = (
        hasattr(signal, "SIGALRM")
        and hasattr(signal, "setitimer")
        and threading.current_thread() is threading.main_thread()
    )
    if use_alarm:
        def _timeout_handler(_signum, _frame):
            raise CasTimeoutError("تجاوزت عملية التحقق المهلة الزمنية المسموحة.")

        previous_handler = signal.getsignal(signal.SIGALRM)
        signal.signal(signal.SIGALRM, _timeout_handler)
        signal.setitimer(signal.ITIMER_REAL, timeout_seconds)
        try:
            return fn()
        finally:
            signal.setitimer(signal.ITIMER_REAL, 0.0)
            signal.signal(signal.SIGALRM, previous_handler)

    with ThreadPoolExecutor(max_workers=1) as executor:
        future = executor.submit(fn)
        try:
            return future.result(timeout=timeout_seconds)
        except FuturesTimeoutError as exc:
            raise CasTimeoutError("تجاوزت عملية التحقق المهلة الزمنية المسموحة.") from exc


def _are_equivalent(lhs_expr: Any, rhs_expr: Any) -> Tuple[bool, str]:
    diff = sp.simplify(lhs_expr - rhs_expr)
    if diff == 0 or diff is sp.S.Zero:
        return True, "0"
    trig_diff = sp.trigsimp(sp.expand_complex(lhs_expr - rhs_expr))
    if trig_diff == 0:
        return True, "0"
    if not diff.free_symbols:
        val = complex(diff.evalf(20))
        if abs(val) < 1e-7:
            return True, f"{abs(val):.2e}"
    return False, str(diff)[:120]


def _verify_step_pair(lhs_raw: str, rhs_raw: str, step_no: Optional[int] = None) -> Dict[str, Any]:
    lhs_expr = _safe_parse_to_sympy(lhs_raw)
    rhs_expr = _safe_parse_to_sympy(rhs_raw)
    label = f"الخطوة {step_no}" if step_no is not None else "تكافؤ الخطوات"
    ok, detail = _are_equivalent(lhs_expr, rhs_expr)
    if ok:
        return {
            "check": "step_equivalence",
            "stepNo": step_no,
            "status": "passed",
            "ok": True,
            "message": f"{label}: تكافؤ جبري صحيح ✓ (الفرق = {detail}).",
        }
    return {
        "check": "step_equivalence",
        "stepNo": step_no,
        "status": "failed",
        "ok": False,
        "message": f"{label}: عدم تكافؤ جبري محتمل بين الطرفين (الفرق المتبقي: {detail}).",
        "diff": detail,
    }


def _verify_equation_equality(expr_raw: str, step_no: Optional[int] = None) -> Dict[str, Any]:
    if "=" not in expr_raw:
        # Still validate expression safety even without '='
        parse_safe_ast(expr_raw)
        return {
            "check": "step_equation",
            "stepNo": step_no,
            "status": "skipped",
            "ok": True,
            "message": f"الخطوة {step_no}: لا تحتوي على معادلة مساواة مباشرة للفحص.",
        }
    parts = [p.strip() for p in expr_raw.split("=") if p.strip()]
    if len(parts) < 2:
        raise CasExpressionError("EXPRESSION_REJECTED", "صيغة معادلة غير مكتملة.")
    for idx in range(len(parts) - 1):
        res = _verify_step_pair(parts[idx], parts[idx + 1], step_no=step_no)
        if not res["ok"]:
            return res
    return {
        "check": "step_equation",
        "stepNo": step_no,
        "status": "passed",
        "ok": True,
        "message": f"الخطوة {step_no}: جميع المساويات متكافئة جبرياً ✓.",
    }


def _verify_root_substitution(equation_raw: str, variable_raw: str, roots_raw: List[str]) -> List[Dict[str, Any]]:
    results: List[Dict[str, Any]] = []
    if "=" in equation_raw:
        lhs_s, rhs_s = equation_raw.split("=", 1)
        residual_expr = _safe_parse_to_sympy(lhs_s) - _safe_parse_to_sympy(rhs_s)
    else:
        residual_expr = _safe_parse_to_sympy(equation_raw)

    symbols = _build_sympy_symbols()
    var_name = variable_raw.strip()
    var_sym = symbols.get(var_name, symbols["z"]) if var_name in ALLOWED_VARIABLES else symbols["z"]

    for r_raw in roots_raw[:MAX_ITEMS]:
        r_expr = _safe_parse_to_sympy(str(r_raw))
        subbed = sp.simplify(residual_expr.subs(var_sym, r_expr))
        if subbed == 0 or abs(complex(subbed.evalf(20))) < 1e-6:
            results.append({
                "check": "root_substitution",
                "root": str(r_raw)[:60],
                "status": "passed",
                "ok": True,
                "message": "الجذر يحقق المعادلة الأصلية عند التعويض العكسي ✓.",
            })
        else:
            results.append({
                "check": "root_substitution",
                "root": str(r_raw)[:60],
                "status": "failed",
                "ok": False,
                "message": f"الجذر لا يحقق المعادلة الأصلية (الباقي: {str(subbed)[:80]}).",
            })
    return results


def _verify_polar_argument(x_raw: Any, y_raw: Any, expected_arg_raw: str) -> Dict[str, Any]:
    x_expr = _safe_parse_to_sympy(str(x_raw))
    y_expr = _safe_parse_to_sympy(str(y_raw))
    arg_expr = _safe_parse_to_sympy(str(expected_arg_raw))
    xv = float(sp.re(x_expr.evalf(20)))
    yv = float(sp.re(y_expr.evalf(20)))
    expected = float(sp.re(arg_expr.evalf(20)))
    if abs(xv) < 1e-12 and abs(yv) < 1e-12:
        return {
            "check": "polar_argument",
            "status": "skipped",
            "ok": True,
            "message": "الزاوية الأساسية غير معرّفة عند نقطة الأصل (0, 0).",
        }
    actual_mod = math.atan2(yv, xv) % (2.0 * math.pi)
    expected_mod = expected % (2.0 * math.pi)
    delta = abs(actual_mod - expected_mod)
    delta = min(delta, 2.0 * math.pi - delta)
    if delta < 1e-4:
        return {
            "check": "polar_argument",
            "status": "passed",
            "ok": True,
            "message": f"الزاوية الأساسية (atan2) والربع صحيحان ✓ ({actual_mod:.4f} rad).",
            "computedArgRad": round(actual_mod, 6),
        }
    return {
        "check": "polar_argument",
        "status": "failed",
        "ok": False,
        "message": f"عدم تطابق في الربع أو السعة الأساسية: المحسوب {actual_mod:.4f} rad مقابل {expected_mod:.4f} rad.",
        "computedArgRad": round(actual_mod, 6),
    }


def _validate_payload_expressions(payload: Dict[str, Any]) -> None:
    """Validate EVERY expression in the payload via strict AST rules before running SymPy."""
    steps = payload.get("steps")
    if isinstance(steps, list):
        for item in steps[:MAX_ITEMS]:
            if not isinstance(item, dict):
                continue
            if "lhs" in item and "rhs" in item and item["lhs"] is not None and item["rhs"] is not None:
                parse_safe_ast(str(item["lhs"]))
                parse_safe_ast(str(item["rhs"]))
            elif item.get("sympyExpr") is not None:
                raw = str(item["sympyExpr"])
                if "=" in raw:
                    for part in [p.strip() for p in raw.split("=") if p.strip()]:
                        parse_safe_ast(part)
                else:
                    parse_safe_ast(raw)

    roots_checks = payload.get("rootsChecks")
    if isinstance(roots_checks, list):
        for rc in roots_checks[:10]:
            if not isinstance(rc, dict):
                continue
            eq = str(rc.get("equation") or "").strip()
            if eq:
                if "=" in eq:
                    lhs_s, rhs_s = eq.split("=", 1)
                    parse_safe_ast(lhs_s)
                    parse_safe_ast(rhs_s)
                else:
                    parse_safe_ast(eq)
            roots = rc.get("roots") or []
            if isinstance(roots, list):
                for r in roots[:MAX_ITEMS]:
                    parse_safe_ast(str(r))

    polar_checks = payload.get("polarChecks")
    if isinstance(polar_checks, list):
        for pc in polar_checks[:10]:
            if not isinstance(pc, dict):
                continue
            if pc.get("x") is not None:
                parse_safe_ast(str(pc["x"]))
            if pc.get("y") is not None:
                parse_safe_ast(str(pc["y"]))
            if pc.get("arg") is not None:
                parse_safe_ast(str(pc["arg"]))


def run_verification(payload: Dict[str, Any]) -> Dict[str, Any]:
    _validate_payload_expressions(payload)

    def _execute() -> Dict[str, Any]:
        if sp is None:
            raise RuntimeError("SYMPY_UNAVAILABLE")

        diagnostics: List[Dict[str, Any]] = []

        steps = payload.get("steps")
        if isinstance(steps, list):
            for idx, item in enumerate(steps[:MAX_ITEMS]):
                if not isinstance(item, dict):
                    continue
                step_no = item.get("stepNo") or (idx + 1)
                if "lhs" in item and "rhs" in item and item["lhs"] and item["rhs"]:
                    diagnostics.append(_verify_step_pair(str(item["lhs"]), str(item["rhs"]), step_no=step_no))
                elif item.get("sympyExpr"):
                    diagnostics.append(_verify_equation_equality(str(item["sympyExpr"]), step_no=step_no))

        roots_checks = payload.get("rootsChecks")
        if isinstance(roots_checks, list):
            for rc in roots_checks[:10]:
                if not isinstance(rc, dict):
                    continue
                eq = str(rc.get("equation") or "").strip()
                var = str(rc.get("variable") or "z").strip()
                roots = rc.get("roots") or []
                if eq and isinstance(roots, list) and roots:
                    diagnostics.extend(_verify_root_substitution(eq, var, [str(r) for r in roots]))

        polar_checks = payload.get("polarChecks")
        if isinstance(polar_checks, list):
            for pc in polar_checks[:10]:
                if not isinstance(pc, dict):
                    continue
                if pc.get("x") is not None and pc.get("y") is not None and pc.get("arg"):
                    diagnostics.append(_verify_polar_argument(pc["x"], pc["y"], str(pc["arg"])))

        failed = [d for d in diagnostics if d.get("status") in ("failed", "flagged") or d.get("ok") is False]
        passed = [d for d in diagnostics if d.get("status") == "passed"]
        skipped = [d for d in diagnostics if d.get("status") == "skipped"]

        if failed:
            overall = "flagged"
        elif passed:
            overall = "verified"
        else:
            overall = "pending"

        return {
            "engine": "sympy",
            "overallStatus": overall,
            "casChecked": len(passed) > 0 or len(failed) > 0,
            "summary": {
                "total": len(diagnostics),
                "passed": len(passed),
                "failed": len(failed),
                "skipped": len(skipped),
            },
            "diagnostics": diagnostics,
        }

    return _run_with_timeout(_execute, EVAL_TIMEOUT_SECONDS)


def handle_post_request(headers: Any, raw_body: bytes, client_ip: str = "unknown") -> Tuple[int, Dict[str, Any]]:
    """Pure request processor so unit tests can exercise every HTTP status path cleanly."""
    if not is_request_authorized(headers):
        return 401, {"ok": False, "code": "UNAUTHORIZED", "error": "Authentication required"}

    content_type = str(headers.get("Content-Type") or "").lower().split(";", 1)[0].strip()
    if content_type != "application/json":
        return 415, {"ok": False, "error": "نوع المحتوى يجب أن يكون application/json.", "code": "UNSUPPORTED_MEDIA_TYPE"}

    caller_key = f"{client_ip}"
    if not _check_rate_limit(caller_key):
        return 429, {"ok": False, "error": "تم تجاوز الحد المسموح من طلبات التحقق الرياضي.", "code": "RATE_LIMITED"}

    if len(raw_body) == 0:
        return 400, {"ok": False, "error": "حجم طلب التحقق الرياضي غير صالح.", "code": "EMPTY_PAYLOAD"}
    if len(raw_body) > MAX_PAYLOAD_BYTES:
        return 413, {"ok": False, "error": "حجم طلب التحقق الرياضي يتجاوز الحد المسموح.", "code": "PAYLOAD_TOO_LARGE"}

    try:
        payload = json.loads(raw_body.decode("utf-8"))
        if not isinstance(payload, dict):
            return 400, {"ok": False, "error": "صيغة الطلب يجب أن تكون كائن JSON.", "code": "INVALID_PAYLOAD"}
    except Exception:
        return 400, {"ok": False, "error": "تعذر قراءة بيانات JSON للتحقق الرياضي.", "code": "INVALID_JSON"}

    try:
        result = run_verification(payload)
        return 200, result
    except CasExpressionError as exc:
        return 400, {"ok": False, "error": exc.message, "code": exc.code}
    except CasTimeoutError:
        return 408, {"ok": False, "error": "انتهت المهلة الزمنية للتحقق الرياضي.", "code": "COMPUTATION_TIMEOUT"}
    except RuntimeError:
        return 503, {"ok": False, "error": "محرك التحقق الرمزي غير متوفر حالياً.", "code": "ENGINE_UNAVAILABLE"}
    except Exception:
        return 500, {"ok": False, "error": "حدث خطأ داخلي في محرك التحقق الرمزي.", "code": "INTERNAL_ERROR"}


class handler(BaseHTTPRequestHandler):
    def _send_json(self, status_code: int, body: Dict[str, Any], extra_headers: Optional[Dict[str, str]] = None) -> None:
        raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("X-Content-Type-Options", "nosniff")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        self._send_json(200, {
            "ok": True,
            "status": "healthy",
        })

    def do_POST(self) -> None:
        try:
            content_len = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            content_len = -1

        if content_len <= 0:
            self._send_json(400, {"ok": False, "error": "حجم طلب التحقق الرياضي غير صالح.", "code": "INVALID_CONTENT_LENGTH"})
            return
        if content_len > MAX_PAYLOAD_BYTES:
            self._send_json(413, {"ok": False, "error": "حجم طلب التحقق الرياضي يتجاوز الحد المسموح.", "code": "PAYLOAD_TOO_LARGE"})
            return

        client_ip = (
            str(self.headers.get("X-Forwarded-For") or "").split(",", 1)[0].strip()
            or (self.client_address[0] if self.client_address else "unknown")
        )
        raw_body = self.rfile.read(content_len)
        status_code, body = handle_post_request(self.headers, raw_body, client_ip=client_ip)
        extra = {"Retry-After": "60"} if status_code == 429 else None
        self._send_json(status_code, body, extra_headers=extra)
