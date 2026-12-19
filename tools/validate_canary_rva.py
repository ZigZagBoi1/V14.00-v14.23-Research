#!/usr/bin/env python3
"""Offline validator for the __stack_chk_guard load-base RVA correction.

The committed 14.22 load base is 0xffffffff80210000 and the committed
(stack-canary) absolute is 0xffffffff83b5c310. Their difference is 0x394C310.
Older docs and a code comment carried different RVAs for the same pair; this
validator fails closed if one of those stale constants returns.

This is a documentation/anchor check: runtime KASLR math in kernel.js uses the
absolute value and is unaffected. No console, no payload, no network.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GUARD_UNSLID = 0xFFFFFFFF83B5C310
TEXT_BASE = 0xFFFFFFFF80210000
EXPECTED_RVA = 0x394C310

# Historical files that carried a contradicted RVA. A stale value reappearing
# in any of them is a regression; new files should cite the correction doc.
SCAN_FILES = (
    "findings/state/DISCOVERIES.md",
    "exploit/native/kernel.js",
    "kernel-recon/OFFSETS_14.22_AND_1400_PORT.md",
    "findings/kernel/insane_ideas_BANK_2026-12-07.md",
    "findings/kernel/kaslr_defeat_strategy.md",
)
STALE_TOKENS = re.compile(r"0x(?:39AC310|19B4C310)", re.IGNORECASE)

# DISCOVERIES.md is append-only: the 2026-12-04 collab row keeps its original
# text. Allow exactly that one historical row, and require the dated correction
# row below it (checked by check_correction_row).
HISTORICAL_ROW_FILE = "findings/state/DISCOVERIES.md"
HISTORICAL_ROW_MARKER = "| collab | 2026-12-04 |"
DOC_PATH = ROOT / "findings" / "CANARY_RVA_CORRECTION_2026-12-12.md"


def guard_rva(guard: int = GUARD_UNSLID, base: int = TEXT_BASE) -> int:
    """RVA of the canary global, computed from the committed load base."""
    return (guard - base) & 0xFFFFFFFFFFFFFFFF


def scan_stale(root: Path = ROOT) -> list[str]:
    """Fail if a superseded RVA reappears outside the one historical ledger row."""
    errors: list[str] = []
    for relative in SCAN_FILES:
        path = root / relative
        if not path.is_file():
            errors.append(f"missing scanned file: {relative}")
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        historical_seen = False
        for match in STALE_TOKENS.finditer(text):
            line_start = text.rfind("\n", 0, match.start()) + 1
            line_end = text.find("\n", match.end())
            line_text = text[line_start:] if line_end == -1 else text[line_start:line_end]
            if (relative == HISTORICAL_ROW_FILE
                    and HISTORICAL_ROW_MARKER in line_text
                    and not historical_seen):
                historical_seen = True
                continue
            line = text.count("\n", 0, match.start()) + 1
            errors.append(f"stale canary RVA {match.group(0)} at {relative}:{line}")
    return errors


def check_correction_row(root: Path = ROOT) -> list[str]:
    """The historical row is tolerable only because a dated correction follows it."""
    path = root / HISTORICAL_ROW_FILE
    if not path.is_file():
        return [f"missing ledger file: {HISTORICAL_ROW_FILE}"]
    text = path.read_text(encoding="utf-8")
    lowered = text.lower()
    if ("correction 2026-12-12" not in lowered
            or f"{EXPECTED_RVA:#x}" not in lowered):
        return [f"missing dated canary-RVA correction row in {HISTORICAL_ROW_FILE}"]
    return []


def check_doc(root: Path = ROOT) -> list[str]:
    path = root / DOC_PATH.relative_to(ROOT)
    if not path.is_file():
        return [f"missing canary RVA correction doc: {path.name}"]
    text = path.read_text(encoding="utf-8")
    needed = (
        f"{GUARD_UNSLID:#x}",
        f"{TEXT_BASE:#x}",
        f"{EXPECTED_RVA:#x}",
        "0x60000",
    )
    return [f"correction doc missing {token}" for token in needed if token.lower() not in text.lower()]


def validate(root: Path = ROOT) -> tuple[int, list[str]]:
    errors: list[str] = []
    if guard_rva() != EXPECTED_RVA:
        errors.append(f"arithmetic drift: guard RVA {guard_rva():#x} != {EXPECTED_RVA:#x}")
    errors.extend(scan_stale(root))
    errors.extend(check_correction_row(root))
    errors.extend(check_doc(root))
    return guard_rva(), errors


def main(argv: list[str] | None = None) -> int:
    root = Path(argv[0]).resolve() if argv else ROOT
    rva, errors = validate(root)
    print(f"guard RVA: {rva:#x}")
    if errors:
        for error in errors:
            print(f"FAIL: {error}", file=sys.stderr)
        return 1
    print("canary RVA correction OK (no console, no payload)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
