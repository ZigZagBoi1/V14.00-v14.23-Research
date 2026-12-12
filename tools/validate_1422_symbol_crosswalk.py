#!/usr/bin/env python3
"""Offline crosswalk validator for the two committed PS5 14.22 symbol maps.

The repository carries two independently produced 14.22 function maps:

  * findings/kernel-14.22-function-names.tsv - 25,150 IDA rows with mostly
    descriptive names (PR #358, 99.27% named in its PR body).
  * kernel-recon/symbols_named_14.22.csv - 8,319 named rows with mostly
    FreeBSD-style names, used throughout the kernel-recon notes.

They are not interchangeable. This validator pins the address overlap, the
name disagreement, and the alias pairs that explain part of that disagreement.
It is static-only: no console, no network, no payloads.

Run: .venv/bin/python tools/validate_1422_symbol_crosswalk.py
"""
from __future__ import annotations

import csv
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TSV_PATH = ROOT / "findings" / "kernel-14.22-function-names.tsv"
CSV_PATH = ROOT / "kernel-recon" / "symbols_named_14.22.csv"
DOC_PATH = ROOT / "findings" / "KERNEL_1422_SYMBOL_CROSSWALK_2026-12-12.md"

TSV_HEADER = ("ea", "name", "size", "thunk")
CSV_HEADER = ("address", "size", "name", "stock_freebsd", "module")
ADDRESS_RE = re.compile(r"^0x[0-9a-fA-F]+$")

# Pinned against the committed corpora; changing either map requires an
# explicit re-audit and a new row in the crosswalk document.
PINNED_COUNTS = {
    "tsv_rows": 25150,
    "csv_rows": 8319,
    "shared_addresses": 5934,
    "csv_only_addresses": 2385,
    "tsv_only_addresses": 19216,
    "exact_name_matches": 1209,
}

# (address, CSV/FreeBSD-style name, TSV/descriptive name). These are alias
# pairs at the same address, not evidence that either name is a measured
# upstream symbol.
PINNED_ALIASES = (
    ("0xffffffff8045a3d0", "savectx", "cpu_save_context_state"),
    ("0xffffffff8045a520", "resumectx", "cpu_restore_context_state"),
    ("0xffffffff80460ce0", "memcpy", "kmem_memcpy_buf"),
    ("0xffffffff80460e00", "copyout", "uaccess_copyout_user_buf"),
)


def load_tsv(path: Path) -> dict[str, tuple[str, str, str]]:
    """Load an ea/name/size/thunk TSV, rejecting malformed or duplicate rows."""
    rows: dict[str, tuple[str, str, str]] = {}
    with path.open(encoding="utf-8", errors="replace") as stream:
        header = stream.readline().rstrip("\r\n").split("\t")
        if tuple(header) != TSV_HEADER:
            raise ValueError(f"unexpected TSV header: {header!r}")
        for line in stream:
            if not line.strip():
                continue
            fields = line.rstrip("\r\n").split("\t")
            if len(fields) != 4:
                raise ValueError(f"malformed TSV row: {line[:120]!r}")
            address, name, size, thunk = fields
            if not ADDRESS_RE.match(address):
                raise ValueError(f"invalid TSV address: {address!r}")
            if address in rows:
                raise ValueError(f"duplicate TSV address: {address}")
            rows[address] = (name, size, thunk)
    return rows


def load_csv(path: Path) -> dict[str, dict[str, str]]:
    """Load the named-function CSV, rejecting malformed or duplicate rows."""
    rows: dict[str, dict[str, str]] = {}
    with path.open(encoding="utf-8", newline="", errors="replace") as stream:
        reader = csv.DictReader(stream)
        if tuple(reader.fieldnames or ()) != CSV_HEADER:
            raise ValueError(f"unexpected CSV header: {reader.fieldnames!r}")
        for row in reader:
            address = row["address"]
            if not address or not ADDRESS_RE.match(address):
                raise ValueError(f"invalid CSV address: {address!r}")
            if not row["name"]:
                raise ValueError(f"empty CSV name at {address}")
            if address in rows:
                raise ValueError(f"duplicate CSV address: {address}")
            rows[address] = row
    return rows


def crosswalk(tsv: dict, csv_rows: dict) -> dict[str, int]:
    """Derive the overlap/count summary from two loaded maps."""
    shared = set(tsv) & set(csv_rows)
    return {
        "tsv_rows": len(tsv),
        "csv_rows": len(csv_rows),
        "shared_addresses": len(shared),
        "csv_only_addresses": len(set(csv_rows) - set(tsv)),
        "tsv_only_addresses": len(set(tsv) - set(csv_rows)),
        "exact_name_matches": sum(1 for address in shared if tsv[address][0] == csv_rows[address]["name"]),
    }


def check_aliases(tsv: dict, csv_rows: dict) -> list[str]:
    """Fail closed when a pinned alias pair disappears or is relabelled."""
    errors: list[str] = []
    for address, csv_name, tsv_name in PINNED_ALIASES:
        if address not in csv_rows:
            errors.append(f"missing CSV alias row {address} ({csv_name})")
        elif csv_rows[address]["name"] != csv_name:
            errors.append(f"CSV alias changed at {address}: {csv_rows[address]['name']!r}")
        if address not in tsv:
            errors.append(f"missing TSV alias row {address} ({tsv_name})")
        elif tsv[address][0] != tsv_name:
            errors.append(f"TSV alias changed at {address}: {tsv[address][0]!r}")
    return errors


def check_doc(doc: Path) -> list[str]:
    """Keep the human-readable crosswalk in sync with the pinned counts."""
    if not doc.is_file():
        return [f"missing crosswalk document: {doc}"]
    text = doc.read_text(encoding="utf-8")
    errors: list[str] = []
    for key, value in PINNED_COUNTS.items():
        if f"{value:,}" not in text:
            errors.append(f"crosswalk document missing pinned count {key}={value:,}")
    for address, csv_name, tsv_name in PINNED_ALIASES:
        if csv_name not in text or tsv_name not in text:
            errors.append(f"crosswalk document missing alias pair at {address}")
    return errors


def validate(root: Path = ROOT) -> tuple[dict[str, int], list[str]]:
    """Validate the committed corpus; return (summary, errors)."""
    try:
        tsv = load_tsv(root / TSV_PATH.relative_to(ROOT))
        csv_rows = load_csv(root / CSV_PATH.relative_to(ROOT))
    except (OSError, ValueError) as exc:
        return {}, [str(exc)]
    summary = crosswalk(tsv, csv_rows)
    errors: list[str] = []
    for key, expected in PINNED_COUNTS.items():
        if summary.get(key) != expected:
            errors.append(f"{key} changed: {summary.get(key)} != {expected}")
    errors.extend(check_aliases(tsv, csv_rows))
    errors.extend(check_doc(root / DOC_PATH.relative_to(ROOT)))
    return summary, errors


def main(argv: list[str] | None = None) -> int:
    root = Path(argv[0]).resolve() if argv else ROOT
    summary, errors = validate(root)
    for key in ("tsv_rows", "csv_rows", "shared_addresses", "csv_only_addresses",
                "tsv_only_addresses", "exact_name_matches"):
        if key in summary:
            print(f"{key}: {summary[key]}")
    if errors:
        for error in errors:
            print(f"FAIL: {error}", file=sys.stderr)
        return 1
    print("14.22 symbol crosswalk OK (no console, no payload)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
