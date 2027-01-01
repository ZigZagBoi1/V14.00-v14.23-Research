#!/usr/bin/env python3
"""Tests for tools/validate_zero_byte_captures.py (fail-closed empty-capture guard)."""

import contextlib
import io
import tempfile
import unittest
from pathlib import Path

from tools import validate_zero_byte_captures as guard

ROOT = Path(__file__).resolve().parent.parent


def _row(grade: str, capture: str) -> str:
    return f"| 2027-01-01 000000 | probe-vgrade | claim | result | {grade} | {capture} |\n"


class ZeroByteGuardTests(unittest.TestCase):
    def test_committed_index_has_only_v_grades_on_zero_byte_captures(self):
        errors = guard.check_index()
        self.assertEqual(errors, [])

    def test_committed_cli_passes(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = guard.main([])
        self.assertEqual(code, 0, out.getvalue())
        self.assertIn("OK:", out.getvalue())

    def _fixture(self, grades: list[str]):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        cap = root / "details" / "empty_20261019_000000.txt"
        cap.parent.mkdir(parents=True)
        cap.write_bytes(b"")
        index = root / "details" / "INDEX.md"
        index.write_text("".join(_row(g, "details/empty_20261019_000000.txt")
                                 for g in grades), encoding="utf-8")
        return index, root, "details/empty_20261019_000000.txt"

    def test_m_grade_on_a_zero_byte_capture_fails(self):
        index, root, cap = self._fixture(["?", "M"])
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = guard.main(["--index", str(index), "--root", str(root)])
        self.assertEqual(code, 1, out.getvalue())
        self.assertIn("graded M", out.getvalue())

    def test_s_and_i_grades_on_a_zero_byte_capture_fail(self):
        for grade in ("S", "I"):
            index, root, cap = self._fixture([grade])
            self.assertTrue(any("graded " + grade in e for e in guard.check_index(index, root)))

    def test_ungraded_zero_byte_capture_fails(self):
        index, root, cap = self._fixture(["?"])
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = guard.main(["--index", str(index), "--root", str(root)])
        self.assertEqual(code, 1, out.getvalue())
        self.assertIn("no V/D grade", out.getvalue())

    def test_d_grade_on_a_zero_byte_capture_passes(self):
        index, root, cap = self._fixture(["?", "D"])
        self.assertEqual(guard.check_index(index, root), [])

    def test_nonzero_capture_is_out_of_scope(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cap = root / "details" / "nonempty_20261019_000000.txt"
            cap.parent.mkdir(parents=True)
            cap.write_text("DONE\n", encoding="utf-8")
            index = root / "details" / "INDEX.md"
            index.write_text(_row("M", "details/nonempty_20261019_000000.txt"),
                             encoding="utf-8")
            self.assertEqual(guard.check_index(index, root), [])


if __name__ == "__main__":
    unittest.main()
