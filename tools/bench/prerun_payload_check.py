#!/usr/bin/env python3
"""Pre-run check: is the payload the bench host serves the probe you mean to run?

findings/SESSION_2026-12-14.md section 3: twelve runs executed p904 (CI_* beacons) while p905
(CM_*) was believed installed. The install had been checked by file time, and the ``?v=`` value
in the console's fetch is the console's clock, not the host's. The dry-run proves the file on
disk; only a fetch from the host proves what the console will get, and only the beacon tag a run
emits identifies what it executed. This script does that fetch before the run and compares:

  1. the served bytes with the probe file (sha256): the same build, not an older one;
  2. the beacon tag families the served file emits (``GU`` for ``GU_SETUP``...) with the probe's;
  3. with ``--boot FILE``: the served ``native/boot.js`` with the bench extension, and that it
     carries the per-boot ``BOOT_UA`` beacon when FILE does.

When the served payload is another probe of this repository, it is named.

It sends one GET per file, with a ``?v=`` cache-buster as ``boot.js`` does, to the base URL given
(default: the bench host on this PC). It runs nothing on a console and writes nothing.

Exit status: 0 the served payload is the probe; 1 it is not, do not run; 2 nothing usable fetched.

usage:
  python tools/bench/prerun_payload_check.py probes/phase13_webkit/p922_packet_fixed.js --insecure
  python tools/bench/prerun_payload_check.py PROBE --cafile <galberik-userland>/certs/localhost.pem
  python tools/bench/prerun_payload_check.py PROBE --insecure --boot tools/bench/boot.bench-ext.js

The bench host serves HTTPS with its own self-signed certificate. ``--insecure`` skips the
certificate check; use it only with a base URL that is the bench host itself.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass, field
import hashlib
from pathlib import Path
import re
import ssl
import sys
import time
from typing import Callable, Iterable
import urllib.error
import urllib.request


ROOT = Path(__file__).resolve().parents[2]
PROBES = ROOT / "probes"
DEFAULT_BASE = "https://127.0.0.1"
PAYLOAD_PATH = "/document/en/ps5/src/poc/payload.js"
BOOT_PATH = "/document/en/ps5/src/native/boot.js"
BOOT_UA_TAG = "BOOT_UA"
_TAG = re.compile(r"""\bbeacon\(\s*['"`]([A-Za-z][A-Za-z0-9]*)_[A-Za-z0-9_]*['"`]""")


class FetchError(Exception):
    """Nothing usable came back from the host."""


def beacon_families(text: str) -> set[str]:
    """The tag families a payload emits: ``GU`` for ``beacon('GU_SETUP', ...)``."""
    return set(_TAG.findall(text))


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _rel(path: Path) -> str:
    try:
        return path.resolve().relative_to(ROOT).as_posix()
    except ValueError:
        return str(path)


def identify(served: bytes, probes_root: Path = PROBES) -> tuple[list[Path], list[Path]]:
    """Probe files with the served bytes exactly, and probe files with the same tag families."""
    digest = sha256(served)
    fams = beacon_families(served.decode("utf-8", "replace"))
    exact, same_tags = [], []
    for path in sorted(probes_root.rglob("*.js")):
        data = path.read_bytes()
        if sha256(data) == digest:
            exact.append(path)
        elif fams and beacon_families(data.decode("utf-8", "replace")) == fams:
            same_tags.append(path)
    return exact, same_tags


@dataclass
class Assessment:
    ok: bool
    lines: list[str] = field(default_factory=list)


def assess(served: bytes, probe: Path, probes_root: Path = PROBES, tag_only: bool = False) -> Assessment:
    """Decide whether ``served`` is the build of ``probe`` on disk."""
    want = probe.read_bytes()
    want_f = beacon_families(want.decode("utf-8", "replace"))
    got_f = beacon_families(served.decode("utf-8", "replace"))
    same_bytes = sha256(served) == sha256(want)
    lines = [
        "expected: %s  sha256 %s  %d bytes  tags %s" % (_rel(probe), sha256(want)[:16], len(want), _fams(want_f)),
        "served:   sha256 %s  %d bytes  tags %s" % (sha256(served)[:16], len(served), _fams(got_f)),
    ]
    if same_bytes:
        lines.append("OK: the host serves this probe, byte for byte. Identify each run by its %s beacons." % _fams(want_f))
        return Assessment(True, lines)

    exact, same_tags = identify(served, probes_root)
    others = [p for p in exact if p.resolve() != probe.resolve()]
    if others:
        lines.append("STALE: the host serves %s, not %s. Install the probe and run this check again." % (
            ", ".join(_rel(p) for p in others), _rel(probe)))
        return Assessment(False, lines)
    if not want_f:
        lines.append("MISMATCH: the served bytes are not this probe, and it emits no tagged beacon to tell builds apart.")
        return Assessment(False, lines)
    if got_f != want_f:
        named = [p for p in same_tags if p.resolve() != probe.resolve()]
        who = (" Its tags are those of %s." % ", ".join(_rel(p) for p in named)) if named else ""
        lines.append("STALE: the served payload emits %s, the probe emits %s.%s A run now would measure the wrong probe." % (
            _fams(got_f), _fams(want_f), who))
        return Assessment(False, lines)
    if tag_only:
        lines.append("WARN: same tags %s, different bytes (an edited or older build); accepted because of --tag-only." % _fams(want_f))
        return Assessment(True, lines)
    lines.append("STALE: same tags %s, different bytes: an older or edited build of this probe. Reinstall it, "
                 "or pass --tag-only if the served build is meant to differ." % _fams(want_f))
    return Assessment(False, lines)


def assess_boot(served: bytes, boot: Path) -> Assessment:
    want = boot.read_bytes()
    lines = ["boot.js:  served sha256 %s, %s sha256 %s" % (sha256(served)[:16], _rel(boot), sha256(want)[:16])]
    if sha256(served) != sha256(want):
        has = BOOT_UA_TAG.encode() in served
        lines.append("STALE: the served native/boot.js is not %s%s." % (
            _rel(boot), "" if has or BOOT_UA_TAG.encode() not in want else " (it has no %s beacon: the run would not record its firmware)" % BOOT_UA_TAG))
        return Assessment(False, lines)
    lines.append("OK: the host serves %s%s." % (_rel(boot), (", with the per-boot %s beacon" % BOOT_UA_TAG) if BOOT_UA_TAG.encode() in want else ""))
    return Assessment(True, lines)


def _fams(fams: Iterable[str]) -> str:
    fams = sorted(fams)
    return ",".join(f + "_*" for f in fams) if fams else "(none)"


Opener = Callable[..., object]


def fetch(url: str, context: ssl.SSLContext | None, timeout: float, opener: Opener | None = None) -> bytes:
    """GET ``url`` once, past every cache, and return the body of a 200."""
    sep = "&" if "?" in url else "?"
    request = urllib.request.Request(
        url + sep + "v=prerun-%d" % int(time.time() * 1000),
        headers={"Cache-Control": "no-cache", "Pragma": "no-cache"},
    )
    open_url = opener or urllib.request.urlopen
    kwargs = {"timeout": timeout}
    if context is not None and url.startswith("https:"):
        kwargs["context"] = context
    try:
        with open_url(request, **kwargs) as response:
            status = getattr(response, "status", 200)
            body = response.read()
    except urllib.error.HTTPError as exc:
        exc.close()
        raise FetchError("%s answered HTTP %d" % (url, exc.code)) from exc
    except ssl.SSLError as exc:
        raise FetchError("%s: TLS failed (%s). The bench host's certificate is self-signed: pass --cafile with it, "
                         "or --insecure for the bench host itself." % (url, exc)) from exc
    except (urllib.error.URLError, OSError) as exc:
        reason = getattr(exc, "reason", exc)
        if isinstance(reason, ssl.SSLError):
            raise FetchError("%s: TLS failed (%s). The bench host's certificate is self-signed: pass --cafile with it, "
                             "or --insecure for the bench host itself." % (url, reason)) from exc
        raise FetchError("%s: %s" % (url, reason)) from exc
    if status != 200:
        raise FetchError("%s answered HTTP %d" % (url, status))
    if not body:
        raise FetchError("%s answered an empty body" % url)
    return body


def tls_context(insecure: bool, cafile: str | None) -> ssl.SSLContext:
    if insecure:
        context = ssl.create_default_context()
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
        return context
    return ssl.create_default_context(cafile=cafile)


def main(argv: list[str] | None = None, opener: Opener | None = None, out=None) -> int:
    out = out or sys.stdout
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("probe", help="the probe meant to run, e.g. probes/phase13_webkit/p922_packet_fixed.js")
    parser.add_argument("--base", default=DEFAULT_BASE, help="the bench host, as the console reaches it (default %(default)s)")
    parser.add_argument("--payload-path", default=PAYLOAD_PATH, help="default %(default)s")
    parser.add_argument("--boot", metavar="FILE", help="also check the served native/boot.js against FILE (tools/bench/boot.bench-ext.js)")
    parser.add_argument("--boot-path", default=BOOT_PATH, help="default %(default)s")
    tls = parser.add_mutually_exclusive_group()
    tls.add_argument("--insecure", action="store_true", help="skip the certificate check (the bench host's self-signed certificate)")
    tls.add_argument("--cafile", help="the bench host's certificate, to verify against")
    parser.add_argument("--tag-only", action="store_true", help="accept a served build with the probe's tags and different bytes")
    parser.add_argument("--timeout", type=float, default=5.0)
    args = parser.parse_args(argv)

    probe = Path(args.probe)
    if not probe.is_file():
        print("ERROR: no probe file %s" % probe, file=out)
        return 2
    boot = Path(args.boot) if args.boot else None
    if boot is not None and not boot.is_file():
        print("ERROR: no boot file %s" % boot, file=out)
        return 2
    context = tls_context(args.insecure, args.cafile) if args.base.startswith("https:") else None
    base = args.base.rstrip("/")

    try:
        served = fetch(base + args.payload_path, context, args.timeout, opener)
    except FetchError as exc:
        print("ERROR: %s" % exc, file=out)
        return 2
    result = assess(served, probe, tag_only=args.tag_only)
    for line in result.lines:
        print(line, file=out)
    ok = result.ok

    if boot is not None:
        try:
            served_boot = fetch(base + args.boot_path, context, args.timeout, opener)
        except FetchError as exc:
            print("ERROR: %s" % exc, file=out)
            return 2
        boot_result = assess_boot(served_boot, boot)
        for line in boot_result.lines:
            print(line, file=out)
        ok = ok and boot_result.ok

    print("PRE-RUN: %s" % ("GO" if ok else "DO NOT RUN"), file=out)
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
