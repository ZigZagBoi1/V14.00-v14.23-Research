"""Tests for tools/bench/prerun_payload_check.py.

The bounded suite opens no listener: every fetch here goes through an injected opener that answers
from committed probe files. The one end-to-end test against a real loopback HTTP server is opt-in
(PRERUN_LOOPBACK_TESTS=1), as in test_browser_runner_http.
"""

from __future__ import annotations

import functools
import http.server
import io
import os
from pathlib import Path
import shutil
import ssl
import tempfile
import threading
import unittest
import urllib.error

from tools.bench import prerun_payload_check as pre


ROOT = Path(__file__).resolve().parents[1]
WEBKIT = ROOT / "probes" / "phase13_webkit"
P904 = WEBKIT / "p904_copyin_oracle.js"
P905 = WEBKIT / "p905_copyin_mmap.js"
P922 = WEBKIT / "p922_packet_fixed.js"
BOOT_EXT = ROOT / "tools" / "bench" / "boot.bench-ext.js"


class FakeResponse:
    def __init__(self, body: bytes, status: int = 200):
        self.body, self.status = body, status

    def read(self):
        return self.body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class Host:
    """An opener that serves bytes by path and records what was asked."""

    def __init__(self, files: dict[str, bytes]):
        self.files, self.requests = files, []

    def __call__(self, request, timeout=None, context=None):
        self.requests.append((request, context))
        path = request.full_url.split("://", 1)[1].split("/", 1)[1]
        path = "/" + path.split("?", 1)[0]
        if path not in self.files:
            raise urllib.error.HTTPError(request.full_url, 404, "Not Found", {}, io.BytesIO(b""))
        return FakeResponse(self.files[path])


def run(argv, opener):
    out = io.StringIO()
    code = pre.main(argv, opener=opener, out=out)
    return code, out.getvalue()


class PrerunPayloadCheckTests(unittest.TestCase):
    def test_the_section_3_mistake_is_caught_and_the_served_probe_named(self):
        # SESSION_2026-12-14 section 3: p905 believed installed, p904 served, twelve runs of CI_* beacons
        host = Host({pre.PAYLOAD_PATH: P904.read_bytes()})
        code, out = run([str(P905), "--insecure"], host)
        self.assertEqual(code, 1, out)
        self.assertIn("STALE: the host serves probes/phase13_webkit/p904_copyin_oracle.js", out)
        self.assertIn("tags CM_*", out)
        self.assertIn("tags CI_*", out)
        self.assertIn("PRE-RUN: DO NOT RUN", out)

    def test_the_probe_served_byte_for_byte_is_a_go(self):
        code, out = run([str(P905), "--insecure"], Host({pre.PAYLOAD_PATH: P905.read_bytes()}))
        self.assertEqual(code, 0, out)
        self.assertIn("OK: the host serves this probe, byte for byte", out)
        self.assertIn("PRE-RUN: GO", out)

    def test_an_older_build_of_the_same_probe_is_stale_unless_tag_only(self):
        older = P905.read_bytes() + b"\n// an older build\n"
        code, out = run([str(P905), "--insecure"], Host({pre.PAYLOAD_PATH: older}))
        self.assertEqual(code, 1, out)
        self.assertIn("same tags CM_*, different bytes", out)
        code, out = run([str(P905), "--insecure", "--tag-only"], Host({pre.PAYLOAD_PATH: older}))
        self.assertEqual(code, 0, out)
        self.assertIn("WARN: same tags CM_*", out)

    def test_an_edited_build_of_another_probe_is_named_by_its_tags(self):
        edited = P904.read_bytes() + b"\n// edited on the host\n"
        code, out = run([str(P905), "--insecure"], Host({pre.PAYLOAD_PATH: edited}))
        self.assertEqual(code, 1, out)
        self.assertIn("the served payload emits CI_*, the probe emits CM_*", out)
        self.assertIn("Its tags are those of probes/phase13_webkit/p904_copyin_oracle.js", out)

    def test_the_request_is_a_cache_busted_get_of_the_payload_path(self):
        host = Host({pre.PAYLOAD_PATH: P922.read_bytes()})
        code, out = run([str(P922), "--insecure"], host)
        self.assertEqual(code, 0, out)
        (request, context), = host.requests
        self.assertTrue(request.full_url.startswith(pre.DEFAULT_BASE + pre.PAYLOAD_PATH + "?v=prerun-"), request.full_url)
        self.assertEqual(request.get_method(), "GET")
        self.assertEqual(request.get_header("Cache-control"), "no-cache")
        self.assertIsInstance(context, ssl.SSLContext)
        self.assertEqual(context.verify_mode, ssl.CERT_NONE)

    def test_without_insecure_the_certificate_is_checked(self):
        context = pre.tls_context(False, None)
        self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(context.check_hostname)

    def test_nothing_served_is_exit_2(self):
        code, out = run([str(P905), "--insecure"], Host({}))
        self.assertEqual(code, 2, out)
        self.assertIn("HTTP 404", out)

    def test_an_unreachable_host_is_exit_2(self):
        def refuse(request, timeout=None, context=None):
            raise urllib.error.URLError(ConnectionRefusedError(10061, "refused"))
        code, out = run([str(P905), "--insecure"], refuse)
        self.assertEqual(code, 2, out)

    def test_a_tls_failure_says_what_to_pass(self):
        def bad_cert(request, timeout=None, context=None):
            raise urllib.error.URLError(ssl.SSLCertVerificationError(1, "self-signed certificate"))
        code, out = run([str(P905)], bad_cert)
        self.assertEqual(code, 2, out)
        self.assertIn("--insecure", out)
        self.assertIn("--cafile", out)

    def test_the_boot_extension_is_checked_with_its_firmware_beacon(self):
        files = {pre.PAYLOAD_PATH: P922.read_bytes(), pre.BOOT_PATH: BOOT_EXT.read_bytes()}
        code, out = run([str(P922), "--insecure", "--boot", str(BOOT_EXT)], Host(files))
        self.assertEqual(code, 0, out)
        self.assertIn("with the per-boot BOOT_UA beacon", out)
        files[pre.BOOT_PATH] = BOOT_EXT.read_bytes().replace(b"BOOT_UA", b"BOOT_XX")
        code, out = run([str(P922), "--insecure", "--boot", str(BOOT_EXT)], Host(files))
        self.assertEqual(code, 1, out)
        self.assertIn("it has no BOOT_UA beacon", out)

    def test_the_boot_extension_carries_the_firmware_beacon(self):
        text = BOOT_EXT.read_text(encoding="utf-8")
        self.assertIn("beacon('BOOT_UA', 'fw=' + fw + '|fw_offsets=' + fw_offsets", text)
        self.assertLess(text.index("beacon('BOOT_UA'"), text.index("await load_script(`src/poc/payload.js"))

    def test_beacon_families_tell_the_p9xx_probes_apart(self):
        self.assertEqual(pre.beacon_families(P904.read_text(encoding="utf-8")), {"CI"})
        self.assertEqual(pre.beacon_families(P905.read_text(encoding="utf-8")), {"CM"})
        self.assertEqual(pre.beacon_families(P922.read_text(encoding="utf-8")), {"GU"})
        seen = {}
        for path in sorted(WEBKIT.glob("p9[0-9][0-9]_*.js")):
            fams = frozenset(pre.beacon_families(path.read_text(encoding="utf-8")))
            self.assertTrue(fams, path.name)
            self.assertNotIn(fams, seen, "%s and %s emit the same tags" % (path.name, seen.get(fams)))
            seen[fams] = path.name


@unittest.skipUnless(os.environ.get("PRERUN_LOOPBACK_TESTS") == "1",
                     "opt-in loopback only; offline verifier opens no listener")
class PrerunLoopbackTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root, True)
        self.payload = self.root / pre.PAYLOAD_PATH.lstrip("/")
        self.payload.parent.mkdir(parents=True)

        class Quiet(http.server.SimpleHTTPRequestHandler):
            def log_message(self, *args):
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(self.root)))
        self.addCleanup(self.server.server_close)
        thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(self.server.shutdown)
        self.base = "http://127.0.0.1:%d" % self.server.server_address[1]

    def test_a_stale_install_then_the_right_one(self):
        shutil.copyfile(P904, self.payload)
        out = io.StringIO()
        self.assertEqual(pre.main([str(P905), "--base", self.base], out=out), 1, out.getvalue())
        shutil.copyfile(P905, self.payload)
        out = io.StringIO()
        self.assertEqual(pre.main([str(P905), "--base", self.base], out=out), 0, out.getvalue())


if __name__ == "__main__":
    unittest.main()
