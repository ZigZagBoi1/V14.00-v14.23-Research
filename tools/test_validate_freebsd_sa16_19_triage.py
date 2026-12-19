"""Offline tests for the FreeBSD SA-16..19 window triage validator."""
from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from tools import validate_freebsd_sa16_19_triage as v

ROOT = Path(__file__).resolve().parent.parent
RUNNER = ROOT / "tools" / "validate_freebsd_sa16_19_triage.py"
DOC_REL = Path("findings") / "FREEBSD_SA16_19_WINDOW_TRIAGE_2026-12-16.md"


class TriageValidatorTests(unittest.TestCase):
    def test_committed_doc_passes_cli(self):
        proc = subprocess.run(
            [sys.executable, str(RUNNER)],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("FreeBSD SA-16..19 window triage pins OK", proc.stdout)

    def test_deleted_table_row_is_detected(self):
        """Fail-closed proof: dropping one advisory row must exit 1."""
        source = ROOT / DOC_REL
        self.assertTrue(source.is_file(), f"real triage doc missing: {source}")
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            (root / "findings").mkdir()
            doc = root / DOC_REL
            shutil.copyfile(source, doc)
            lines = doc.read_text(encoding="utf-8").splitlines(keepends=True)
            for index, line in enumerate(lines):
                if v.ROW_RE.match(line):
                    del lines[index]
                    break
            else:
                self.fail("real doc has no advisory table rows to delete")
            doc.write_text("".join(lines), encoding="utf-8")
            proc = subprocess.run(
                [sys.executable, str(RUNNER), str(root)],
                cwd=ROOT,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(proc.returncode, 1, proc.stderr)
            self.assertIn("advisory-row-count", proc.stderr)


if __name__ == "__main__":
    unittest.main()
