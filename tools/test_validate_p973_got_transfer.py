"""Offline checks for the p973 GOT-transfer validator."""
import contextlib
import io
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tools import validate_p973_got_transfer as v

DOC_NAME = "p973_fw1400_got_transfer_20261118.md"


class ArithmeticTests(unittest.TestCase):
    def test_got_target(self):
        self.assertEqual(v.got_target(), v.GOT_TARGET)

    def test_control_read(self):
        self.assertEqual(v.control_read(), v.CONTROL_READ)


class DocCheckTests(unittest.TestCase):
    def run_main_on(self, text):
        with tempfile.TemporaryDirectory() as tmp:
            doc_dir = Path(tmp) / "details"
            doc_dir.mkdir()
            (doc_dir / DOC_NAME).write_text(text, encoding="utf-8")
            with mock.patch.object(v, "ROOT", Path(tmp)):
                with contextlib.redirect_stdout(io.StringIO()):
                    return v.main()

    def test_committed_doc_passes(self):
        self.assertEqual(v.main(), 0)

    def test_present_rd_beacon_fails(self):
        text = (v.ROOT / "details" / DOC_NAME).read_text(encoding="utf-8")
        text += "\nPRESENT BEACON: DG-RD-i1 fired in the same UID\n"
        self.assertEqual(self.run_main_on(text), 1)

    def test_missing_negated_read_bracketing_fails_closed(self):
        text = (v.ROOT / "details" / DOC_NAME).read_text(encoding="utf-8")
        text = "\n".join(line for line in text.splitlines() if v.RD_BEACON not in line) + "\n"
        self.assertEqual(self.run_main_on(text), 1)


if __name__ == "__main__":
    unittest.main()
