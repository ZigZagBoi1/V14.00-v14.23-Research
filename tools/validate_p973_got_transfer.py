#!/usr/bin/env python3
"""Offline validator for the p973 14.00 import-GOT transfer arithmetic."""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

WKBASE = 0x807055000
GOT_OFFSET_1410 = 0x3350850
GOT_TARGET = 0x80A3A5850
VP = 0x80EF55B28
CONTROL_READ = 0x80EF55A28
CONTROL_DELTA = 0x100
RD_BEACON = "DG-RD-i1"
NEGATED_RD = re.compile(r"no\s+`DG-RD-i1`|`DG-RD-i1`\s+(?:does not|did not|not\b|absent\b)", re.I)


def got_target() -> int:
    return WKBASE + GOT_OFFSET_1410


def control_read() -> int:
    return VP - CONTROL_DELTA


def main() -> int:
    errors = []
    if got_target() != GOT_TARGET:
        errors.append(f"WKBASE + GOT_OFFSET != GOT_TARGET: {got_target():#x} != {GOT_TARGET:#x}")
    if control_read() != CONTROL_READ:
        errors.append(f"VP - 0x100 != control read: {control_read():#x} != {CONTROL_READ:#x}")
    doc = ROOT / "details" / "p973_fw1400_got_transfer_20261118.md"
    text = doc.read_text(encoding="utf-8")
    if "DG-TRY-i1-0x80a3a5850" not in text:
        errors.append("missing TRY-i1 beacon in p973 doc")
    rd_lines = [(n, line) for n, line in enumerate(text.splitlines(), 1) if RD_BEACON in line]
    if not rd_lines:
        errors.append("missing negated DG-RD-i1 read-bracketing statement in p973 doc")
    for n, line in rd_lines:
        if not NEGATED_RD.search(line):
            errors.append(f"p973 doc line {n}: unexpected DG-RD-i1 outside negated prose: {line.strip()}")
    if errors:
        for e in errors:
            print(f"FAIL: {e}")
        return 1
    print("OK: p973 GOT-transfer arithmetic holds")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
