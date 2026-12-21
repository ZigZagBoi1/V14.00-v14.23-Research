"""Offline tests for the OPMC/PMU reconciliation validator."""
from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from tools import validate_opmc_pmu_reconciliation as v

ROOT = Path(__file__).resolve().parent.parent
RUNNER = ROOT / "tools" / "validate_opmc_pmu_reconciliation.py"
DOC_REL = Path("findings") / "OPMC_PMU_RECONCILIATION_2026-12-16.md"


class ReconciliationValidatorTests(unittest.TestCase):
    def test_committed_doc_passes_cli(self):
        proc = subprocess.run(
            [sys.executable, str(RUNNER)],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("OPMC/PMU reconciliation pins OK", proc.stdout)

    def test_token_removal_fails_closed(self):
        temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(temp_dir.cleanup)
        root = Path(temp_dir.name)
        (root / "findings").mkdir()
        doc = root / DOC_REL
        shutil.copy2(ROOT / DOC_REL, doc)
        text = doc.read_text(encoding="utf-8")
        self.assertIn("0x934CA8", text)
        doc.write_text(text.replace("0x934CA8", ""), encoding="utf-8")
        proc = subprocess.run(
            [sys.executable, str(RUNNER), str(root)],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 1)
        self.assertIn("FAIL: doc missing token: 0x934CA8", proc.stderr)

    def test_missing_doc_fails_closed(self):
        temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(temp_dir.cleanup)
        root = Path(temp_dir.name)
        errors = v.validate(root)
        self.assertTrue(any("missing reconciliation doc" in e for e in errors))


if __name__ == "__main__":
    unittest.main()
