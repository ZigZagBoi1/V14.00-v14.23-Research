#!/usr/bin/env python3
"""Tests for tools/regen_archives.py."""

import contextlib
import io
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tools import regen_archives


class RegenArchivesCheckTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        (self.root / "probes").mkdir()
        (self.root / "details").mkdir()
        (self.root / "findings").mkdir()
        (self.root / "probes" / "probe.lua").write_text("print('hi')\n",
                                                        encoding="utf-8")
        (self.root / "details" / "run.txt").write_text("result\n",
                                                       encoding="utf-8")
        self._patches = [
            mock.patch.object(regen_archives, "ROOT", self.root),
            mock.patch.object(regen_archives, "DOCS", self.root / "findings"),
        ]
        for patch in self._patches:
            patch.start()

    def tearDown(self):
        for patch in reversed(self._patches):
            patch.stop()
        self._tmp.cleanup()

    def _check(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = regen_archives.main(["--check"])
        return code, out.getvalue()

    def test_check_fails_when_an_archive_is_missing_or_stale(self):
        code, out = self._check()
        self.assertEqual(code, 1)
        self.assertIn("STALE", out)

    def test_archive_output_does_not_depend_on_the_calendar_day(self):
        source = self.root / "probes" / "probe.lua"
        first = regen_archives.render_archive(
            "Title", "Intro", self.root / "probes", [source], "probes")
        second = regen_archives.render_archive(
            "Title", "Intro", self.root / "probes", [source], "probes")
        self.assertEqual(first, second)
        self.assertNotIn("Regenerated 20", first)

    def test_written_archives_use_lf_endings(self):
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(regen_archives.main([]), 0)
        for name in ("ALL_PROBES.md", "ALL_RESULTS.md"):
            self.assertNotIn(b"\r\n", (self.root / "findings" / name).read_bytes())

    def test_a_crlf_copy_of_a_current_archive_is_stale(self):
        with contextlib.redirect_stdout(io.StringIO()):
            regen_archives.main([])
        path = self.root / "findings" / "ALL_PROBES.md"
        path.write_bytes(path.read_bytes().replace(b"\n", b"\r\n"))
        code, out = self._check()
        self.assertEqual(code, 1)
        self.assertIn("ALL_PROBES.md: STALE", out)

    def test_write_then_check_is_current(self):
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(regen_archives.main([]), 0)
        code, out = self._check()
        self.assertEqual(code, 0)
        self.assertIn("current", out)

    def test_appending_a_stale_line_to_a_current_archive_is_detected(self):
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(regen_archives.main([]), 0)
        path = self.root / "findings" / "ALL_PROBES.md"
        path.write_text(path.read_text(encoding="utf-8") + "- `extra.lua` (1 bytes)\n",
                        encoding="utf-8")
        code, out = self._check()
        self.assertEqual(code, 1)
        self.assertIn("ALL_PROBES.md: STALE", out)


class CommittedArchiveTests(unittest.TestCase):
    """The gate must check the real generated archives, not a fixture only."""

    def test_committed_archives_are_current(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = regen_archives.main(["--check"])
        self.assertEqual(
            code, 0,
            "committed archives are stale; regenerate with "
            "python3 tools/regen_archives.py from a canonical LF checkout: "
            + out.getvalue())


if __name__ == "__main__":
    unittest.main()
