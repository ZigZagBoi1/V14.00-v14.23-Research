"""Offline checks for the galberik offset validator."""
import contextlib
import io
import re
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tools import validate_galberik_offsets as v

ROOT = Path(__file__).resolve().parent.parent


class NormalizationTests(unittest.TestCase):
    def test_client_ap_normalizes(self):
        self.assertEqual(v.normalize_client_ap(), v.LOCAL_1410_CLIENT_VP)
        self.assertEqual(v.EXTERNAL_1410_CLIENT_AP + v.TEXT_TO_IMAGE_BIAS, v.LOCAL_1410_CLIENT_VP)

    def test_ret_normalizes(self):
        self.assertEqual(v.normalize_ret(), v.LOCAL_1410_COMMON_STUB)
        self.assertEqual(v.EXTERNAL_1410_RET + v.TEXT_TO_IMAGE_BIAS, v.LOCAL_1410_COMMON_STUB)

    def test_module_lands_above_first_xo(self):
        self.assertTrue(v.module_above_first_xo())


class FourBootTests(unittest.TestCase):
    def test_rows_keep_relative_geometry(self):
        self.assertEqual(v.check_four_boot_rows(), [])


class P818Tests(unittest.TestCase):
    def test_slides_keep_distance_and_offset(self):
        self.assertEqual(v.check_p818_slides(), [])


class MainTests(unittest.TestCase):
    def test_main_passes_on_the_committed_p818_evidence(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = v.main()
        self.assertEqual(code, 0, out.getvalue())

    def test_main_fails_when_a_p818_slide_is_missing(self):
        source = ROOT / "details" / "p818_fw1400_rva_20261118.md"
        lines = source.read_text(encoding="utf-8").splitlines(keepends=True)
        slide = re.compile(r"^\| \d+ \| `(0x[0-9a-f]+)` \| `(0x[0-9a-f]+)` \|")
        hit = next(i for i, line in enumerate(lines) if slide.match(line))
        mutated = lines[:hit] + lines[hit + 1:]

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            target = root / "details" / "p818_fw1400_rva_20261118.md"
            target.parent.mkdir(parents=True)
            target.write_text("".join(mutated), encoding="utf-8")
            out = io.StringIO()
            with mock.patch.object(v, "ROOT", root):
                with contextlib.redirect_stdout(out):
                    code = v.main()
        self.assertEqual(code, 1, out.getvalue())
        self.assertIn("expected 16 p818 slides, got 15", out.getvalue())


if __name__ == "__main__":
    unittest.main()
