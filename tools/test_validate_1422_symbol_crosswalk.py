"""Offline tests for the 14.22 symbol crosswalk validator."""
from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from tools import validate_1422_symbol_crosswalk as v

ROOT = Path(__file__).resolve().parent.parent
RUNNER = ROOT / "tools" / "validate_1422_symbol_crosswalk.py"


class CrosswalkUnitTests(unittest.TestCase):
    def make_fixture(self, tsv_rows=(), csv_rows=(), doc_text="doc"):
        temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(temp_dir.cleanup)
        root = Path(temp_dir.name)
        (root / "findings").mkdir()
        (root / "kernel-recon").mkdir()
        tsv_path = root / "findings" / "kernel-14.22-function-names.tsv"
        csv_path = root / "kernel-recon" / "symbols_named_14.22.csv"
        doc_path = root / "findings" / "KERNEL_1422_SYMBOL_CROSSWALK_2026-12-12.md"
        tsv_path.write_text(
            "ea\tname\tsize\tthunk\n"
            + "\n".join("\t".join(row) for row in tsv_rows) + "\n",
            encoding="utf-8",
        )
        csv_path.write_text(
            "address,size,name,stock_freebsd,module\n"
            + "".join(f"{a},,{n},,\n" for a, n in csv_rows),
            encoding="utf-8",
        )
        doc_path.write_text(doc_text, encoding="utf-8")
        return root, tsv_path, csv_path, doc_path

    def test_shared_csv_only_tsv_only_and_exact_names_are_counted(self):
        address, csv_name, tsv_name = v.PINNED_ALIASES[0]
        root, tsv_path, csv_path, _ = self.make_fixture(
            tsv_rows=[(address, tsv_name, "10", "0"), ("0x2", "tsv_only", "1", "0")],
            csv_rows=[(address, csv_name), ("0x3", "csv_only")],
        )
        summary = v.crosswalk(v.load_tsv(tsv_path), v.load_csv(csv_path))
        self.assertEqual(summary, {
            "tsv_rows": 2,
            "csv_rows": 2,
            "shared_addresses": 1,
            "csv_only_addresses": 1,
            "tsv_only_addresses": 1,
            "exact_name_matches": 0,
        })

    def test_duplicate_tsv_address_is_rejected(self):
        _, tsv_path, _, _ = self.make_fixture(
            tsv_rows=[("0x1", "one", "1", "0"), ("0x1", "again", "1", "0")]
        )
        with self.assertRaisesRegex(ValueError, "duplicate TSV address"):
            v.load_tsv(tsv_path)

    def test_duplicate_csv_address_is_rejected(self):
        _, _, csv_path, _ = self.make_fixture(csv_rows=[("0x1", "one"), ("0x1", "again")])
        with self.assertRaisesRegex(ValueError, "duplicate CSV address"):
            v.load_csv(csv_path)

    def test_missing_pinned_alias_fails_closed(self):
        root, _, _, _ = self.make_fixture()
        errors = v.check_aliases(v.load_tsv(root / "findings/kernel-14.22-function-names.tsv"),
                                 v.load_csv(root / "kernel-recon/symbols_named_14.22.csv"))
        self.assertEqual(len(errors), len(v.PINNED_ALIASES) * 2)
        self.assertTrue(all("missing" in error for error in errors))

    def test_malformed_tsv_header_is_rejected(self):
        _, tsv_path, _, _ = self.make_fixture()
        tsv_path.write_text("ea\tname\twrong\tthunk\n0x1\tx\t1\t0\n", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "unexpected TSV header"):
            v.load_tsv(tsv_path)

    def test_doc_must_carry_pinned_counts(self):
        _, _, _, doc_path = self.make_fixture(doc_text="no counts here")
        errors = v.check_doc(doc_path)
        self.assertEqual(len(errors), len(v.PINNED_COUNTS) + len(v.PINNED_ALIASES))


class RepositorySnapshotTests(unittest.TestCase):
    def test_committed_maps_pass_command_line_validator(self):
        proc = subprocess.run(
            [sys.executable, str(RUNNER)],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("shared_addresses: 5934", proc.stdout)
        self.assertIn("exact_name_matches: 1209", proc.stdout)
        self.assertIn("14.22 symbol crosswalk OK", proc.stdout)


if __name__ == "__main__":
    unittest.main()
