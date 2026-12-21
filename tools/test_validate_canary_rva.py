"""Offline tests for the canary RVA correction validator."""
from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from tools import validate_canary_rva as v

ROOT = Path(__file__).resolve().parent.parent
RUNNER = ROOT / "tools" / "validate_canary_rva.py"


class CanaryRvaUnitTests(unittest.TestCase):
    def make_root(self):
        temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(temp_dir.cleanup)
        root = Path(temp_dir.name)
        for relative in v.SCAN_FILES:
            path = root / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            if relative == v.HISTORICAL_ROW_FILE:
                path.write_text(
                    f"| old RVA 0x39AC310 | collab | 2026-12-04 |\n"
                    f"| Correction 2026-12-12: RVA {v.EXPECTED_RVA:#x} |\n",
                    encoding="utf-8",
                )
            else:
                path.write_text("clean\n", encoding="utf-8")
        doc = root / "findings" / "CANARY_RVA_CORRECTION_2026-12-12.md"
        doc.write_text(
            f"{v.GUARD_UNSLID:#x} - {v.TEXT_BASE:#x} = {v.EXPECTED_RVA:#x} (0x60000)\n",
            encoding="utf-8",
        )
        return root

    def test_rva_is_derived_not_hardcoded_from_a_stale_doc(self):
        self.assertEqual(v.guard_rva(), v.EXPECTED_RVA)
        self.assertNotEqual(v.guard_rva(), 0x39AC310)

    def test_lower_case_stale_token_is_detected(self):
        root = self.make_root()
        path = root / v.SCAN_FILES[0]
        path.write_text("RVA = 0x39ac310\n", encoding="utf-8")
        errors = v.scan_stale(root)
        self.assertEqual(len(errors), 1)
        self.assertIn(f"{v.SCAN_FILES[0]}:1", errors[0])

    def test_other_stale_rva_is_detected(self):
        root = self.make_root()
        path = root / v.SCAN_FILES[-1]
        path.write_text("kernel_base + 0x19b4c310\n", encoding="utf-8")
        errors = v.scan_stale(root)
        self.assertEqual(len(errors), 1)
        self.assertIn("0x19b4c310", errors[0])

    def test_clean_tree_passes(self):
        root = self.make_root()
        self.assertEqual(v.validate(root), (v.EXPECTED_RVA, []))

    def test_second_stale_token_in_ledger_fails(self):
        root = self.make_root()
        path = root / v.HISTORICAL_ROW_FILE
        path.write_text(path.read_text(encoding="utf-8") + "| new bad row 0x39AC310 |\n", encoding="utf-8")
        errors = v.scan_stale(root)
        self.assertEqual(len(errors), 1)
        self.assertIn("DISCOVERIES.md:3", errors[0])

    def test_missing_correction_row_fails_closed(self):
        root = self.make_root()
        path = root / v.HISTORICAL_ROW_FILE
        path.write_text("| old RVA 0x39AC310 | collab | 2026-12-04 |\n", encoding="utf-8")
        errors = v.validate(root)[1]
        self.assertTrue(any("missing dated canary-RVA correction row" in error for error in errors))

    def test_missing_doc_fails_closed(self):
        root = self.make_root()
        (root / "findings" / "CANARY_RVA_CORRECTION_2026-12-12.md").unlink()
        errors = v.validate(root)[1]
        self.assertTrue(any("missing canary RVA correction doc" in error for error in errors))


class RepositorySnapshotTests(unittest.TestCase):
    def test_committed_tree_passes_command_line_validator(self):
        proc = subprocess.run(
            [sys.executable, str(RUNNER)],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("guard RVA: 0x394c310", proc.stdout)
        self.assertIn("canary RVA correction OK", proc.stdout)


if __name__ == "__main__":
    unittest.main()
