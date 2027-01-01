#!/usr/bin/env python3
"""Fail-closed guard: a 0-byte capture can never carry a positive grade.

A zero-byte capture contains no beacon, host or handler bytes, so it can only
support a V (died / empty output) or D (confirmed dead end from other evidence)
grade. Historical `?` seed rows are tolerated only when a later appended V/D
row exists for the same capture path; any M/S/I grade on a 0-byte file, or any
0-byte capture left without a V/D grade, fails the offline gate.

Usage:
    python tools/validate_zero_byte_captures.py [--index PATH] [--root PATH]
"""

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INDEX = ROOT / "details" / "INDEX.md"
EMPTY_ONLY = {"V", "D"}
POSITIVE = {"M", "S", "I"}


def check_index(index: Path = INDEX, root: Path = ROOT) -> list[str]:
    errors: list[str] = []
    by_capture: dict[str, set[str]] = {}
    for lineno, line in enumerate(index.read_text(encoding="utf-8").splitlines(), 1):
        if not line.startswith("| 20"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) < 6:
            continue
        grade, capture = cells[4], cells[5]
        if not capture.startswith("details/") or not capture.endswith(".txt"):
            continue
        path = root / capture
        if not path.is_file() or path.stat().st_size != 0:
            continue
        by_capture.setdefault(capture, set()).add(grade)
        if grade in POSITIVE:
            errors.append(f"{index}:{lineno}: {capture} is 0 bytes but graded {grade}")

    for capture, grades in sorted(by_capture.items()):
        if not (grades & EMPTY_ONLY):
            errors.append(
                f"{index}: {capture} is 0 bytes and has no V/D grade "
                f"(grades present: {', '.join(sorted(grades))})")
    return errors


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--index", type=Path, default=INDEX)
    ap.add_argument("--root", type=Path, default=ROOT)
    args = ap.parse_args(argv)
    errors = check_index(args.index, args.root)
    if errors:
        for error in errors:
            print(f"FAIL: {error}")
        return 1
    print("OK: zero-byte captures carry only V/D grades")
    return 0


if __name__ == "__main__":
    sys.exit(main())
