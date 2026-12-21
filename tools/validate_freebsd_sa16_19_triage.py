#!/usr/bin/env python3
"""Offline validator for the FreeBSD SA-16..SA-19 window triage doc.

Pins the structure and key tokens of
findings/FREEBSD_SA16_19_WINDOW_TRIAGE_2026-12-16.md so a later edit cannot
silently drop advisory rows, narrowed candidates, or the citation-conflict
evidence. Fail-closed: every missing token, row, or count is a named error
and exits 1. Static-only: no console, no network.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOC_PATH = ROOT / "findings" / "FREEBSD_SA16_19_WINDOW_TRIAGE_2026-12-16.md"

EXPECTED_ROW_COUNT = 92
# A data row is "| SA-YY:NN | name | cve | VERDICT | evidence |"; the verdict
# column anchors the count so the summary table in section 0 is not matched.
ROW_RE = re.compile(
    r"^\| SA-(?:16|17|18|19):\d+ \| [^|]+ \| [^|]+ \| "
    r"(?:OUT_OF_SCOPE_USERLAND|DEAD_SUBSYSTEM_ABSENT|DEAD_FIXED_BEFORE_FORK|"
    r"DEAD_ABSENT_BY_CONSTRUCTION|PLATFORM_ERRATA|ALREADY_TRIAGED|NOT_LIVE) \|",
    re.MULTILINE,
)

# Nine CVE tokens spanning the seven narrowed candidates.
CVE_TOKENS = (
    "CVE-2016-1885",
    "CVE-2018-6916",
    "CVE-2018-6918",
    "CVE-2018-6922",
    "CVE-2018-6923",
    "CVE-2018-6924",
    "CVE-2019-5595",
    "CVE-2019-5608",
    "CVE-2019-5611",
)

VERDICT_KEYWORD_RE = re.compile(r"(total|verdict|rows?|advisories)", re.IGNORECASE)


def check_doc(path: Path = DOC_PATH) -> list[str]:
    """Return a list of named errors; empty list means the doc validates."""
    if not path.is_file():
        return [f"check doc-exists: missing triage doc: {path}"]
    text = path.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n")
    errors: list[str] = []

    # Check 1: advisory table row count.
    rows = ROW_RE.findall(text)
    if len(rows) != EXPECTED_ROW_COUNT:
        errors.append(
            f"check advisory-row-count: found {len(rows)} verdict-anchored "
            f"data rows, expected {EXPECTED_ROW_COUNT}"
        )

    # Check 2: narrowed-candidate CVE tokens.
    for token in CVE_TOKENS:
        if token not in text:
            errors.append(f"check cve-token: missing {token}")

    # Check 3: verdict-count line consistent with the 92-row total.
    verdict_ok = any(
        str(EXPECTED_ROW_COUNT) in line and VERDICT_KEYWORD_RE.search(line)
        for line in text.splitlines()
    )
    if not verdict_ok:
        errors.append(
            f"check verdict-count: no line contains {EXPECTED_ROW_COUNT} together "
            "with a total/verdict/rows/advisories keyword"
        )

    # Check 4: section 5 citation-conflict tokens.
    lowered = text.lower()
    kills_near_ptrace = any(
        "kills" in line.lower() and "ptrace" in line.lower()
        for line in text.splitlines()
    )
    if not kills_near_ptrace:
        errors.append("check citation-conflict-kills: no line has 'kills' near 'ptrace'")
    if "obs_{" not in lowered:
        errors.append("check citation-conflict-obs: missing token 'obs_{'")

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
        f"FreeBSD SA-16..19 window triage pins OK "
        f"({EXPECTED_ROW_COUNT} rows, {len(CVE_TOKENS)} CVE tokens)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
