#!/usr/bin/env python3
"""Turn a recon session JSONL into a readable report.

Usage:
    python3 recon/host/analyze.py                     # newest session
    python3 recon/host/analyze.py recon/captures/session-....jsonl
    python3 recon/host/analyze.py --out recon/reports/run.md
    python3 recon/host/analyze.py --json              # machine-readable
"""

import argparse
import datetime
import json
import pathlib
import sys
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parents[2]
RECON = ROOT / "recon"
STATE = RECON / "state"
REPORTS = RECON / "reports"


def newest_session():
    pointer = STATE / "latest-session"
    if pointer.is_file():
        candidate = pathlib.Path(pointer.read_text(encoding="utf-8").strip())
        if candidate.is_file():
            return candidate
    files = sorted((RECON / "captures").glob("session-*.jsonl"))
    if not files:
        raise SystemExit("no capture session found under recon/captures")
    return files[-1]


def load_records(path):
    records = []
    with path.open("r", encoding="utf-8", errors="replace") as handle:
        for number, line in enumerate(handle, 1):
            line = line.strip()
            if not line:
                continue
            try:
                records.append(json.loads(line))
            except json.JSONDecodeError as error:
                print("warning: %s:%d: %s" % (path, number, error), file=sys.stderr)
    return records


def data_fields(text):
    fields = {}
    if not text:
        return fields
    for part in str(text).split("|"):
        if "=" not in part:
            fields[part] = ""
            continue
        key, value = part.split("=", 1)
        fields[key] = value
    return fields


def group_runs(records):
    runs = {}
    for record in records:
        run = record.get("run")
        if not run or run == "?":
            continue
        entry = runs.setdefault(
            run,
            {
                "run": run,
                "phase": record.get("phase", "?"),
                "variant": record.get("variant", "?"),
                "started": record.get("iso", ""),
                "ua": "",
                "beacons": [],
            },
        )
        if record.get("kind") == "run_start":
            entry["phase"] = record.get("phase", entry["phase"])
            entry["variant"] = record.get("variant", entry["variant"])
            entry["ua"] = record.get("ua", "")
            entry["started"] = record.get("iso", entry["started"])
        elif record.get("kind") == "beacon":
            entry["beacons"].append(record)
    for entry in runs.values():
        entry["beacons"].sort(key=lambda item: (item.get("seq", 0), item.get("ts", 0)))
    return runs


def fetch(entry, tag):
    for beacon in reversed(entry["beacons"]):
        if beacon.get("tag") == tag:
            return beacon
    return None


def fetch_all(entry, tag):
    return [beacon for beacon in entry["beacons"] if beacon.get("tag") == tag]


def qword_field(fields, offset):
    """RC_* qword dumps use '0x%08x' keys (recon_qwords)."""
    return fields.get("0x%08x" % offset, fields.get("0x%02x" % offset, "-"))


def reassemble_dump(entry, prefix):
    """Return {buffer_id: bytearray} for tags named <prefix>_DUMP."""
    buffers = defaultdict(dict)
    for beacon in entry["beacons"]:
        if beacon.get("tag") != prefix + "_DUMP":
            continue
        fields = data_fields(beacon.get("data"))
        try:
            identifier = int(fields.get("id", "-1"))
            offset = int(fields.get("off", "0"))
            raw = bytes.fromhex(fields.get("hex", ""))
        except ValueError:
            continue
        for index, value in enumerate(raw):
            buffers[identifier][offset + index] = value
    out = {}
    for identifier, sparse in buffers.items():
        if not sparse:
            continue
        size = max(sparse) + 1
        data = bytearray(size)
        for offset, value in sparse.items():
            data[offset] = value
        out[identifier] = data
    return out


def hexdump(data, base=0):
    lines = []
    for offset in range(0, len(data), 16):
        chunk = data[offset:offset + 16]
        hexpart = " ".join("%02x" % byte for byte in chunk)
        ascii_part = "".join(chr(byte) if 32 <= byte < 127 else "." for byte in chunk)
        lines.append("%04x  %-47s  %s" % (base + offset, hexpart, ascii_part))
    return "\n".join(lines)


def nonzero_qwords(data):
    out = []
    for offset in range(0, len(data) - 7, 8):
        value = int.from_bytes(data[offset:offset + 8], "little")
        if value:
            out.append((offset, value))
    return out


def classify(entry):
    verdict = fetch(entry, "VERDICT")
    value = data_fields(verdict.get("data")).get("value", "") if verdict else ""
    result = fetch(entry, "RC_ADD_RESULT")
    add = data_fields(result.get("data")) if result else {}
    if value.startswith("RECON_CALADD_OK"):
        return "ADD_OK", value
    if value.startswith("RECON_CALADD_EXCEPTION"):
        return "ADD_EXCEPTION", value
    if value.startswith("RECON_WINNER_DUMP"):
        return "WINNER_DUMP", value
    if value.startswith("RECON_HAS_ONLY"):
        return "HAS_ONLY", value
    if value.startswith("RECON_NO_ADD"):
        return "NO_ADD", value
    if value.startswith("RECON_PHASE_TIMEOUT"):
        return "TIMEOUT", value
    if value.startswith("INCONCLUSIVE"):
        return "INCONCLUSIVE", value
    if not verdict:
        if entry["beacons"]:
            return "NO_VERDICT", "last=" + entry["beacons"][-1].get("tag", "?")
        return "EMPTY", ""
    return "OTHER", value


def winner_of(entry):
    for tag in ("RC_SCAN_WIN", "RC_EARLY_WIN"):
        beacon = fetch(entry, tag)
        if not beacon:
            continue
        fields = data_fields(beacon.get("data"))
        try:
            identifier = int(fields.get("id", "-1"))
        except ValueError:
            identifier = -1
        if identifier >= 0:
            return identifier, fields
    return None, {}


def report(records, path, include_all_dumps=False):
    runs = group_runs(records)
    lines = []
    lines.append("# PS5 14.23 recon analysis")
    lines.append("")
    lines.append("- Session: `%s`" % path)
    lines.append("- Generated: %s" % datetime.datetime.now().isoformat(timespec="seconds"))
    lines.append("- Runs: %d" % len(runs))
    lines.append("")

    table = [
        "| run | phase | variant | verdict | add | winner | table | wrapper |",
        "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for run in sorted(runs):
        entry = runs[run]
        kind, value = classify(entry)
        result = data_fields((fetch(entry, "RC_ADD_RESULT") or {}).get("data", ""))
        add = "-"
        if result:
            add = ("ok" if result.get("ok") == "1" else (result.get("name") or "fail"))
        winner, fields = winner_of(entry)
        early = data_fields((fetch(entry, "RC_EARLY") or {}).get("data", ""))
        table.append(
            "| %s | %s | %s | %s | %s | %s | %s | %s |"
            % (
                run,
                entry["phase"],
                entry["variant"],
                kind,
                add,
                winner if winner is not None else "-",
                early.get("table", fields.get("table", qword_field(fields, 0x58))),
                early.get("wrapper", fields.get("wrapper", qword_field(fields, 0x68))),
            )
        )
    lines.extend(table)
    lines.append("")

    for run in sorted(runs):
        entry = runs[run]
        kind, value = classify(entry)
        lines.append("## %s — %s / %s" % (run, entry["phase"], entry["variant"]))
        lines.append("")
        if entry.get("ua"):
            lines.append("- UA: `%s`" % entry["ua"])
        lines.append("- Verdict: **%s** %s" % (kind, value))
        lines.append("")

        key_tags = [
            "RUN_START",
            "PHASE_START",
            "BOOT",
            "SETUP",
            "SCAN_ENTER",
            "RC_EARLY",
            "RC_FACES",
            "RC_SCAN_WIN",
            "RC_CAL_PRE",
            "CAL_TARGET",
            "RC_PICK",
            "RC_PICKED",
            "RC_PICK_TABLE_FALLBACK",
            "RC_ADD_SETUP",
            "RC_ADD_TUPLE",
            "RC_HAS",
            "RC_ADD_RESULT",
            "VERDICT",
            "RC_EARLY_SCAN",
            "RC_SCAN_SCAN",
            "RC_ADD_POST_SCAN",
        ]
        for tag in key_tags:
            beacon = fetch(entry, tag)
            if beacon:
                lines.append("- `%s`: %s" % (tag, beacon.get("data", "")))
        lines.append("")

        dump_prefixes = ["RC_SCAN_WIN", "RC_EARLY_WIN", "RC_ADD_POST"]
        if include_all_dumps:
            dump_prefixes = sorted(
                {beacon["tag"][:-5] for beacon in entry["beacons"] if beacon.get("tag", "").endswith("_DUMP")}
            )
        for prefix in dump_prefixes:
            buffers = reassemble_dump(entry, prefix)
            for identifier in sorted(buffers):
                data = buffers[identifier]
                if not any(data):
                    continue
                lines.append("### %s buffer %d (%d bytes)" % (prefix, identifier, len(data)))
                lines.append("")
                lines.append("```")
                lines.append(hexdump(data))
                lines.append("```")
                pointers = ["+0x%02x=0x%x" % (offset, value) for offset, value in nonzero_qwords(data)]
                lines.append("")
                lines.append("Non-zero qwords: `%s`" % (" ".join(pointers) if pointers else "none"))
                lines.append("")

        scan = fetch(entry, "RC_SCAN_SCAN") or fetch(entry, "RC_EARLY_SCAN")
        if scan:
            lines.append("Carrier scan: `%s`" % scan.get("data", ""))
            lines.append("")

        burst = fetch_all(entry, "ENTRY_BURST")
        if burst:
            seen = sorted(
                int(data_fields(beacon.get("data")).get("n", "0")) for beacon in burst
            )
            expected = list(range(1, (max(seen) if seen else 0) + 1))
            missing = [number for number in expected if number not in seen]
            lines.append("Beacon burst: received=%d missing=%s" % (len(seen), missing or "none"))
            lines.append("")

    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("session", nargs="?", default=None)
    parser.add_argument("--out", default=None)
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--all-dumps", action="store_true")
    args = parser.parse_args()

    path = pathlib.Path(args.session) if args.session else newest_session()
    records = load_records(path)
    if args.json:
        runs = group_runs(records)
        payload = {
            "session": str(path),
            "runs": [
                {
                    "run": run,
                    "phase": runs[run]["phase"],
                    "variant": runs[run]["variant"],
                    "verdict": classify(runs[run]),
                    "beacons": runs[run]["beacons"],
                }
                for run in sorted(runs)
            ],
        }
        print(json.dumps(payload, indent=2))
        return

    markdown = report(records, path, include_all_dumps=args.all_dumps)
    if args.out:
        REPORTS.mkdir(parents=True, exist_ok=True)
        output = pathlib.Path(args.out)
        output.write_text(markdown, encoding="utf-8")
        print("wrote " + str(output))
    else:
        print(markdown, end="")


if __name__ == "__main__":
    main()
