"""
Vercel Python Serverless Function: POST /api/cas/verify
Deterministic Neuro-Symbolic Math Verification Engine (SymPy).

Checks:
1. Algebraic equivalence between consecutive steps: simplify(lhs - rhs) == 0
2. Root back-substitution for quadratic / polynomial / square-root / De Moivre equations
3. Principal argument quadrant verification: atan2(y, x) mod 2*pi

Security:
- Strictly bounded expression length and restricted safe SymPy namespace (NO raw eval).
- Rejects dunder attributes, import statements, or unsafe characters.
"""

from http.server import BaseHTTPRequestHandler
import json
import math
import re
from typing import Any, Dict, List, Optional, Tuple

import sympy as sp
from sympy.parsing.sympy_parser import (
    convert_xor,
    implicit_multiplication_application,
    parse_expr,
    standard_transformations,
)

MAX_PAYLOAD_BYTES = 256 * 1024
MAX_EXPR_LEN = 400
MAX_ITEMS = 60

TRANSFORMATIONS = standard_transformations + (
    implicit_multiplication_application,
    convert_xor,
)

SAFE_LOCALS: Dict[str, Any] = {
    "x": sp.Symbol("x"),
    "y": sp.Symbol("y"),
    "z": sp.Symbol("z"),
    "r": sp.Symbol("r", real=True, positive=True),
    "theta": sp.Symbol("theta", real=True),
    "t": sp.Symbol("t"),
    "k": sp.Symbol("k", integer=True),
    "n": sp.Symbol("n", integer=True),
    "a": sp.Symbol("a"),
    "b": sp.Symbol("b"),
    "c": sp.Symbol("c"),
    "i": sp.I,
    "I": sp.I,
    "pi": sp.pi,
    "e": sp.E,
    "E": sp.E,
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
    "Symbol": None,
}

UNSAFE_TOKEN_RE = re.compile(r"(__|import|exec|eval|open|lambda|getattr|setattr|globals|locals|builtins|class|def|;)", re.IGNORECASE)
ALLOWED_CHARS_RE = re.compile(r"^[0-9a-zA-Z\s\+\-\*/\^\(\)\.,=<>\\{}]+$")


def _normalize_latex_ish(expr: str) -> str:
    s = str(expr or "").strip()
    # Strip surrounding math delimiters
    s = s.replace("$$", "").replace("$", "").strip()
    s = s.replace("−", "-").replace("–", "-").replace("×", "*").replace("÷", "/")
    s = s.replace("π", "pi").replace("θ", "theta").replace("√", "sqrt")
    s = s.replace("²", "^2").replace("³", "^3")
    # Common LaTeX conversions
    s = re.sub(r"\\left|\\right", "", s)
    s = re.sub(r"\\cdot|\\times", "*", s)
    s = re.sub(r"\\div", "/", s)
    s = re.sub(r"\\pi\b", "pi", s)
    s = re.sub(r"\\theta\b", "theta", s)
    s = re.sub(r"\\(sin|cos|tan|cot|sec|csc|ln|log|exp|arg)\b", r"\1", s)
    # \frac{a}{b} -> ((a)/(b)) for non-nested braces (up to 3 passes)
    for _ in range(3):
        next_s = re.sub(r"\\[dt]?frac\{([^{}]+)\}\{([^{}]+)\}", r"((\1)/(\2))", s)
        if next_s == s:
            break
        s = next_s
    # \sqrt[n]{a} -> ((a)**(1/(n))), \sqrt{a} -> sqrt(a)
    for _ in range(3):
        next_s = re.sub(r"\\sqrt\[([^\[\]]+)\]\{([^{}]+)\}", r"((\2)**(1/(\1)))", s)
        next_s = re.sub(r"\\sqrt\{([^{}]+)\}", r"sqrt(\1)", next_s)
        if next_s == s:
            break
        s = next_s
    s = s.replace("{", "(").replace("}", ")")
    s = s.replace("\\", "")
    s = s.replace("^", "**")
    return s.strip()


def _safe_parse(raw: str) -> Tuple[Optional[sp.Expr], Optional[str]]:
    cleaned = _normalize_latex_ish(raw)
    if not cleaned:
        return None, "تعبير رياضي فارغ"
    if len(cleaned) > MAX_EXPR_LEN:
        return None, "التعبير الرياضي أطول من الحد المسموح"
    if UNSAFE_TOKEN_RE.search(cleaned) or not ALLOWED_CHARS_RE.match(cleaned):
        return None, f"تعبير غير مدعوم للفحص الرمزي: {raw[:60]}"
    try:
        expr = parse_expr(cleaned, local_dict=SAFE_LOCALS, transformations=TRANSFORMATIONS, evaluate=True)
        return expr, None
    except Exception as exc:
        return None, f"تعذر تحليل التعبير الرياضي ({type(exc).__name__})"


def _are_equivalent(lhs_expr: sp.Expr, rhs_expr: sp.Expr) -> Tuple[bool, str]:
    try:
        diff = sp.simplify(lhs_expr - rhs_expr)
        if diff == 0 or diff is sp.S.Zero:
            return True, "0"
        trig_diff = sp.trigsimp(sp.expand_complex(lhs_expr - rhs_expr))
        if trig_diff == 0:
            return True, "0"
        # Numeric spot-check fallback for constant expressions (e.g. roots/trig)
        if not diff.free_symbols:
            val = complex(diff.evalf(20))
            if abs(val) < 1e-7:
                return True, f"{abs(val):.2e}"
        return False, str(diff)[:120]
    except Exception as exc:
        return False, f"ERR:{type(exc).__name__}"


def _verify_step_pair(lhs_raw: str, rhs_raw: str, step_no: Optional[int] = None) -> Dict[str, Any]:
    # Support "A = B" inside a single string when lhs/rhs split is given
    lhs_expr, lhs_err = _safe_parse(lhs_raw)
    rhs_expr, rhs_err = _safe_parse(rhs_raw)
    label = f"الخطوة {step_no}" if step_no is not None else "تكافؤ الخطوات"

    if lhs_err or rhs_err or lhs_expr is None or rhs_expr is None:
        return {
            "check": "step_equivalence",
            "stepNo": step_no,
            "status": "skipped",
            "ok": True,
            "message": f"{label}: تم تجاوز الفحص الرمزي ({lhs_err or rhs_err}).",
        }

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
        return {
            "check": "step_equation",
            "stepNo": step_no,
            "status": "skipped",
            "ok": True,
            "message": f"الخطوة {step_no}: لا تحتوي على معادلة مساواة مباشرة للفحص.",
        }
    parts = [p.strip() for p in expr_raw.split("=") if p.strip()]
    if len(parts) < 2:
        return {
            "check": "step_equation",
            "stepNo": step_no,
            "status": "skipped",
            "ok": True,
            "message": f"الخطوة {step_no}: صيغة معادلة غير مكتملة.",
        }
    # Check every consecutive equality in chains like A = B = C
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
        lhs_e, lerr = _safe_parse(lhs_s)
        rhs_e, rerr = _safe_parse(rhs_s)
        if lerr or rerr or lhs_e is None or rhs_e is None:
            return [{
                "check": "root_substitution",
                "status": "skipped",
                "ok": True,
                "message": f"تعذر تحليل المعادلة للتعويض العكسي ({lerr or rerr}).",
            }]
        residual_expr = lhs_e - rhs_e
    else:
        residual_expr, err = _safe_parse(equation_raw)
        if err or residual_expr is None:
            return [{
                "check": "root_substitution",
                "status": "skipped",
                "ok": True,
                "message": f"تعذر تحليل المعادلة للتعويض العكسي ({err}).",
            }]

    var_sym = SAFE_LOCALS.get(variable_raw.strip(), sp.Symbol("z"))
    if not isinstance(var_sym, sp.Symbol):
        var_sym = sp.Symbol("z")

    for idx, r_raw in enumerate(roots_raw[:MAX_ITEMS]):
        r_expr, r_err = _safe_parse(str(r_raw))
        if r_err or r_expr is None:
            results.append({
                "check": "root_substitution",
                "root": str(r_raw),
                "status": "skipped",
                "ok": True,
                "message": f"الجذر #{idx + 1}: تعذر تحليله ({r_err}).",
            })
            continue
        try:
            subbed = sp.simplify(residual_expr.subs(var_sym, r_expr))
            if subbed == 0 or abs(complex(subbed.evalf(20))) < 1e-6:
                results.append({
                    "check": "root_substitution",
                    "root": str(r_raw),
                    "status": "passed",
                    "ok": True,
                    "message": f"الجذر ({r_raw}) يحقق المعادلة الأصلية عند التعويض العكسي ✓.",
                })
            else:
                results.append({
                    "check": "root_substitution",
                    "root": str(r_raw),
                    "status": "failed",
                    "ok": False,
                    "message": f"الجذر ({r_raw}) لا يحقق المعادلة الأصلية (الباقي: {str(subbed)[:80]}).",
                })
        except Exception as exc:
            results.append({
                "check": "root_substitution",
                "root": str(r_raw),
                "status": "flagged",
                "ok": False,
                "message": f"تعذر التحقق من الجذر ({r_raw}): {type(exc).__name__}.",
            })
    return results


def _verify_polar_argument(x_raw: Any, y_raw: Any, expected_arg_raw: str) -> Dict[str, Any]:
    x_expr, x_err = _safe_parse(str(x_raw))
    y_expr, y_err = _safe_parse(str(y_raw))
    arg_expr, arg_err = _safe_parse(str(expected_arg_raw))
    if x_err or y_err or arg_err or x_expr is None or y_expr is None or arg_expr is None:
        return {
            "check": "polar_argument",
            "status": "skipped",
            "ok": True,
            "message": f"تعذر تحليل الإحداثيات القطبية ({x_err or y_err or arg_err}).",
        }
    try:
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
    except Exception as exc:
        return {
            "check": "polar_argument",
            "status": "flagged",
            "ok": False,
            "message": f"تعذر حساب السعة الأساسية: {type(exc).__name__}.",
        }


def run_verification(payload: Dict[str, Any]) -> Dict[str, Any]:
    diagnostics: List[Dict[str, Any]] = []

    # 1. Step expressions (standalone equations or consecutive pairs)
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

    # 2. Root back-substitution checks
    roots_checks = payload.get("rootsChecks")
    if isinstance(roots_checks, list):
        for rc in roots_checks[:15]:
            if not isinstance(rc, dict):
                continue
            eq = str(rc.get("equation") or "").strip()
            var = str(rc.get("variable") or "z").strip()
            roots = rc.get("roots") or []
            if eq and isinstance(roots, list) and roots:
                diagnostics.extend(_verify_root_substitution(eq, var, [str(r) for r in roots]))

    # 3. Polar / De Moivre argument quadrant checks
    polar_checks = payload.get("polarChecks")
    if isinstance(polar_checks, list):
        for pc in polar_checks[:15]:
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


class handler(BaseHTTPRequestHandler):
    def _send_json(self, status_code: int, body: Dict[str, Any]) -> None:
        raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        self._send_json(200, {
            "status": "ok",
            "engine": "sympy",
            "sympyVersion": getattr(sp, "__version__", "unknown"),
        })

    def do_POST(self) -> None:
        try:
            content_len = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            content_len = 0

        if content_len <= 0 or content_len > MAX_PAYLOAD_BYTES:
            self._send_json(400, {"error": "حجم طلب التحقق الرياضي غير صالح."})
            return

        try:
            raw_body = self.rfile.read(content_len)
            payload = json.loads(raw_body.decode("utf-8"))
            if not isinstance(payload, dict):
                self._send_json(400, {"error": "صيغة الطلب يجب أن تكون كائن JSON."})
                return
        except Exception:
            self._send_json(400, {"error": "تعذر قراءة بيانات JSON للتحقق الرياضي."})
            return

        try:
            result = run_verification(payload)
            self._send_json(200, result)
        except Exception as exc:
            self._send_json(500, {
                "error": "حدث خطأ داخلي في محرك التحقق الرمزي.",
                "code": type(exc).__name__,
            })
