import json
import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from api.cas import verify as cas_verify  # noqa: E402

TEST_SECRET = "miyar-cas-unit-test-secret-123456"


class TestCasVerifySecurity(unittest.TestCase):
    def setUp(self) -> None:
        self._prev_secret = os.environ.get("CAS_INTERNAL_SECRET")
        os.environ["CAS_INTERNAL_SECRET"] = TEST_SECRET
        cas_verify.reset_rate_limiter_for_tests()

    def tearDown(self) -> None:
        if self._prev_secret is None:
            os.environ.pop("CAS_INTERNAL_SECRET", None)
        else:
            os.environ["CAS_INTERNAL_SECRET"] = self._prev_secret
        cas_verify.reset_rate_limiter_for_tests()

    def _post(self, payload, headers=None, client_ip="127.0.0.1"):
        base_headers = {
            "Content-Type": "application/json",
            "X-Miyar-Internal-Secret": TEST_SECRET,
        }
        if headers is not None:
            base_headers = headers
        raw = payload if isinstance(payload, bytes) else json.dumps(payload).encode("utf-8")
        return cas_verify.handle_post_request(base_headers, raw, client_ip=client_ip)

    def test_missing_auth_returns_401(self) -> None:
        code, body = self._post(
            {"steps": [{"stepNo": 1, "lhs": "x+1", "rhs": "1+x"}]},
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(code, 401)
        self.assertIs(body.get("ok"), False)
        self.assertEqual(body.get("code"), "UNAUTHORIZED")
        self.assertEqual(body.get("error"), "Authentication required")

    def test_wrong_secret_returns_401(self) -> None:
        code, body = self._post(
            {"steps": [{"stepNo": 1, "lhs": "x+1", "rhs": "1+x"}]},
            headers={
                "Content-Type": "application/json",
                "X-Miyar-Internal-Secret": "wrong-secret-value-123456",
            },
        )
        self.assertEqual(code, 401)
        self.assertEqual(body.get("code"), "UNAUTHORIZED")

    def test_short_env_secret_fails_closed_401(self) -> None:
        os.environ["CAS_INTERNAL_SECRET"] = "too-short"
        code, _ = self._post(
            {"steps": [{"stepNo": 1, "lhs": "x+1", "rhs": "1+x"}]},
            headers={
                "Content-Type": "application/json",
                "X-Miyar-Internal-Secret": "too-short",
            },
        )
        self.assertEqual(code, 401)

    def test_wrong_content_type_returns_415(self) -> None:
        code, body = self._post(
            {"steps": []},
            headers={
                "Content-Type": "text/plain",
                "X-Miyar-Internal-Secret": TEST_SECRET,
            },
        )
        self.assertEqual(code, 415)
        self.assertEqual(body.get("code"), "UNSUPPORTED_MEDIA_TYPE")

    def test_oversized_payload_returns_413(self) -> None:
        oversized = b'{"steps":[{"stepNo":1,"lhs":"' + (b"x" * 5000) + b'","rhs":"x"}]}'
        code, body = self._post(oversized)
        self.assertEqual(code, 413)
        self.assertEqual(body.get("code"), "PAYLOAD_TOO_LARGE")

    def test_rate_limit_blocks_excess_requests_with_429(self) -> None:
        for _ in range(cas_verify.RATE_LIMIT_MAX_REQUESTS):
            code, _ = self._post(
                {"steps": [{"stepNo": 1, "lhs": "__import__('os')", "rhs": "1"}]},
                client_ip="10.0.0.99",
            )
            self.assertNotEqual(code, 429)
        code, body = self._post(
            {"steps": [{"stepNo": 1, "lhs": "__import__('os')", "rhs": "1"}]},
            client_ip="10.0.0.99",
        )
        self.assertEqual(code, 429)
        self.assertEqual(body.get("code"), "RATE_LIMITED")

    def test_injection_payloads_rejected_without_execution_or_echo(self) -> None:
        malicious_inputs = [
            "__import__('os').system('id')",
            "().__class__.__base__",
            "eval('1+1')",
            "open('/etc/passwd')",
            "getattr(x, '__dict__')",
        ]
        for payload in malicious_inputs:
            code, body = self._post({"steps": [{"stepNo": 1, "lhs": payload, "rhs": "0"}]})
            self.assertEqual(code, 400, f"Expected 400 for {payload}, got {code}")
            self.assertIn(body.get("code"), ("EXPRESSION_REJECTED", "EXPRESSION_TOO_COMPLEX"))
            self.assertNotIn(payload, json.dumps(body))

    def test_oversized_expression_rejected(self) -> None:
        long_expr = "+".join(["x"] * 140)
        self.assertGreater(len(long_expr), cas_verify.MAX_EXPR_LEN)
        code, body = self._post({"steps": [{"stepNo": 1, "lhs": long_expr, "rhs": "0"}]})
        self.assertEqual(code, 400)
        self.assertEqual(body.get("code"), "EXPRESSION_TOO_COMPLEX")

    def test_power_towers_rejected(self) -> None:
        for expr in ("9**9**9", "x**x**x", "2**(3**4)", "x**x", "x**100"):
            code, body = self._post({"steps": [{"stepNo": 1, "lhs": expr, "rhs": "1"}]})
            self.assertEqual(code, 400, f"Expected 400 for {expr}, got {code}")
            self.assertEqual(body.get("code"), "EXPRESSION_TOO_COMPLEX")

    def test_valid_authenticated_equivalence(self) -> None:
        if cas_verify.sp is None:
            self.skipTest("sympy is not installed in this container environment")
        code, body = self._post(
            {"steps": [{"stepNo": 1, "lhs": "(x+1)^2", "rhs": "x^2 + 2x + 1"}]}
        )
        self.assertEqual(code, 200)
        self.assertEqual(body.get("engine"), "sympy")
        self.assertEqual(body.get("overallStatus"), "verified")
        self.assertEqual(body.get("casChecked"), True)
        self.assertEqual(body.get("summary", {}).get("passed"), 1)


if __name__ == "__main__":
    unittest.main()
