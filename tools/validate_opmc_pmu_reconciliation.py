#!/usr/bin/env python3
"""Offline validator for the OPMC/PMU reconciliation note.

Pins the tokens and citation density that the reconciliation argument rests on,
so a later edit to the doc cannot silently drop the evidence anchors (counter
values, the (TID, idx, ptr) ABI, the thr_lookup statics, the auth ID, the
corrected SYSENT_PRESENCE wording, or the 0-byte pmu_diag capture).
Fail-closed: any missing check prints a named FAIL line and exits 1.
Static-only: no console, no network.
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOC_PATH = ROOT / "findings" / "OPMC_PMU_RECONCILIATION_2026-12-16.md"

DOC_TOKENS = (
    "0x934CA8",
    "0x104C62",
    "0x1D88E1",
    "(TID",
    "thr_lookup",
    "0xc0010201",
    "0x4800000000010003",
    "cmd6",
    "ESRCH",
    "EINVAL",
    "94a",
    "177b",
    "796a",
    "pmu_diag",
    "0-byte",
)

# Tokens that must appear inside a quoted line (a line starting with '>'),
# i.e. in the quoted SYSENT_PRESENCE text being corrected, not just anywhere.
QUOTED_TOKENS = (
    "silent-success stub shape",
    "no read path",
)

MIN_DETAILS_TABLE_ROWS = 15


def check_doc(path: Path = DOC_PATH) -> list[str]:
    if not path.is_file():
        return [f"missing reconciliation doc: {path}"]
    text = path.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n")
    errors: list[str] = []
    for token in DOC_TOKENS:
        if token not in text:
            errors.append(f"doc missing token: {token}")
    quoted_lines = [line for line in text.splitlines() if line.lstrip().startswith(">")]
    quoted_text = "\n".join(quoted_lines)
    for token in QUOTED_TOKENS:
        if token not in quoted_text:
            errors.append(f"doc missing quoted-correction token: {token}")
    details_rows = [
        line
        for line in text.splitlines()
        if line.lstrip().startswith("|") and "details/" in line
    ]
    if len(details_rows) < MIN_DETAILS_TABLE_ROWS:
        errors.append(
            f"doc has {len(details_rows)} table rows with details/ citations; "
            f"need >= {MIN_DETAILS_TABLE_ROWS}"
        )
    return errors


def validate(root: Path = ROOT) -> list[str]:
    return check_doc(root / DOC_PATH.relative_to(ROOT))


def main(argv: list[str] | None = None) -> int:
    root = Path(argv[0]).resolve() if argv else ROOT
    errors = validate(root)
    if errors:
        for error in errors:
            print(f"FAIL: {error}", file=sys.stderr)
        return 1
    print(
        f"OPMC/PMU reconciliation pins OK "
        f"({len(DOC_TOKENS)} tokens, {len(QUOTED_TOKENS)} quoted tokens, "
        f">= {MIN_DETAILS_TABLE_ROWS} details/ table rows)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
