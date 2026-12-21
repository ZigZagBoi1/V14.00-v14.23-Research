#!/usr/bin/env python3
"""PS5 14.23 recon station.

One process provides everything the console needs:

  * a UDP DNS responder that hijacks ps5.np.playstation.net and
    manuals.playstation.net to this host and blackholes every other name;
  * an HTTPS server on 443 serving recon/agent/ (self-signed cert accepted
    after the guide's warning);
  * a JSONL capture endpoint for every beacon;
  * a plain-HTTP control panel (default :8081) to arm phases/variants and
    watch results from a phone or laptop.

Ports 443 and 53 need root (or CAP_NET_BIND_SERVICE). The control port does
not. Nothing here touches the console except through the guide WebView.

Usage:
    sudo python3 recon/host/station.py --phase 02_reclaim
    sudo python3 recon/host/station.py --phase 04_sweep --sweep-auto
"""

import argparse
import datetime
import json
import os
import pathlib
import socket
import ssl
import struct
import subprocess
import sys
import threading
import time
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlsplit

ROOT = pathlib.Path(__file__).resolve().parents[2]
RECON = ROOT / "recon"
AGENT = RECON / "agent"
STATE = RECON / "state"
CAPTURES = RECON / "captures"
CERT = STATE / "recon-cert.pem"
KEY = STATE / "recon-key.pem"

HIJACK = {b"ps5.np.playstation.net", b"manuals.playstation.net"}

# The station is the console's DNS resolver. Everything outside HIJACK is
# answered NODATA by default so firmware, game, and store downloads cannot
# resolve. Update-check names are labelled separately in the capture log.
BLOCK_UPDATE_SUFFIXES = (b"ps5.update.playstation.net",)
PHASES = ("00_env", "01_font", "02_reclaim", "03_caladd", "04_sweep", "05_entry", "06_fontseg", "07_xmlprobe", "08_krecon")

PHASE_DEFAULTS = {
    "00_env": {"panel": True},
    "01_font": {"panel": True},
    "02_reclaim": {"stopAt": "winner", "panel": False, "addVariant": "no_add"},
    "03_caladd": {"stopAt": "caladd", "panel": False, "addVariant": "exact"},
    "04_sweep": {"stopAt": "caladd", "panel": False, "addVariant": "exact"},
    "05_entry": {"panel": True},
    "06_fontseg": {"panel": False},
    "07_xmlprobe": {"panel": False},
    "08_krecon": {"panel": False},
}

# variant name -> RC fields. Keep names URL/JS safe.
PRESETS = {
    "same": {},
    "stop": {},
    "remove": {},
    "noattr": {},
    "noattrremove": {},
    "pct": {"groomCount": 0},
    "reclaim": {"groomCount": 0, "sprayCount": 2048, "sprayAt": 4},
    "awtest": {"groomCount": 0, "sprayCount": 2048, "sprayAt": 4},
    "sread": {"groomCount": 0, "sprayCount": 2048, "sprayAt": 4},
    "sread2": {"groomCount": 0, "sprayCount": 2048, "sprayAt": 4, "fastStages": 1, "fastJsc": 1},
    "reclaim128": {"groomCount": 0, "sprayCount": 128, "sprayAt": 4},
    "reclaim8192": {"groomCount": 0, "sprayCount": 8192, "sprayAt": 4},
    "reclaimLate": {"groomCount": 0, "sprayCount": 2048, "sprayAt": 39},
    "groom0": {"groomCount": 0},
    "groom2": {"groomCount": 2},
    "groom4": {"groomCount": 4},
    "groom6": {"groomCount": 6},
    "groom8": {"groomCount": 8},
    "groom12": {"groomCount": 12},
    "groom16": {"groomCount": 16},
    "groom24": {"groomCount": 24},
    "groom32": {"groomCount": 32},
    "groom48": {"groomCount": 48},
    "groom64": {"groomCount": 64},
    "groom96": {"groomCount": 96},
    "groom128": {"groomCount": 128},
    "groom162": {"groomCount": 162},
    "exact": {"addVariant": "exact", "freeMode": "style"},
    "exactD": {"addVariant": "exact", "freeMode": "style+delete"},
    "exactOnly": {"addVariant": "exact", "freeMode": "delete"},
    "ref3": {"addVariant": "ref3", "freeMode": "style"},
    "ref3D": {"addVariant": "ref3", "freeMode": "style+delete"},
    "raw": {"addVariant": "raw", "freeMode": "style"},
    "rawD": {"addVariant": "raw", "freeMode": "style+delete"},
    "exactW": {"addVariant": "exactW", "freeMode": "style"},
    "tag0": {"addVariant": "tag_at_0", "freeMode": "style"},
    "status3": {"addVariant": "status3", "freeMode": "style"},
    "maxop0": {"addVariant": "maxop0", "freeMode": "style"},
    "has": {"addVariant": "has_only", "freeMode": "style"},
    "noadd": {"addVariant": "no_add", "freeMode": "style"},
    "pick1": {"addVariant": "exact", "freeMode": "style", "pickNth": 1},
    "pick2": {"addVariant": "exact", "freeMode": "style", "pickNth": 2},
    "pick3": {"addVariant": "exact", "freeMode": "style", "pickNth": 3},
    "continue": {"addVariant": "exact", "freeMode": "style", "continueOnAdd": True},
}

# --sweep-auto rotation order. `continue` is deliberately absent: it may run
# the packed-graph stage, so it must be armed by hand.
SWEEP_ORDER = (
    "has",
    "noadd",
    "exact",
    "exactD",
    "exactOnly",
    "pick1",
    "pick2",
    "pick3",
    "ref3",
    "exactW",
    "tag0",
    "status3",
    "maxop0",
    "raw",
)

MIME = {
    ".html": "text/html",
    ".xhtml": "application/xhtml+xml",
    ".js": "application/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".pem": "application/x-pem-file",
}

COMMON = {
    "mode": "recon",
    "carrierCount": 300,
    "pairCount": 800,
    "stageBiasCells": 11,
    "earlyStringIndex": 1523,
    "earlyDashIndex": 1527,
    "winnerAnchor": 41,
    "carrierBytes": 192,
    "dumpChunk": 96,
    "hasFirst": True,
    "continueOnAdd": False,
    "pickNth": -1,
}

TLS_CERT_LOCK = threading.Lock()


def iso_now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


def say(text):
    print(text, flush=True)


def detect_ip():
    # Prefer a physical LAN interface: a VPN/tailscale/docker address is
    # reachable from this host but not from the console.
    for iface, address in lan_addresses():
        if iface.startswith(("eth", "en", "wl", "wlan", "eno", "enp", "wlp", "wlo")):
            return address
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.connect(("8.8.8.8", 53))
        ip = sock.getsockname()[0]
        sock.close()
        return ip
    except OSError:
        return "127.0.0.1"


def lan_addresses():
    """Best-effort list of (interface, IPv4) for startup diagnostics."""
    try:
        output = subprocess.run(
            ["ip", "-4", "-o", "addr", "show", "scope", "global"],
            check=True, capture_output=True, text=True, timeout=3,
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return []
    found = []
    for line in output.splitlines():
        parts = line.split()
        if len(parts) >= 4 and parts[2] == "inet":
            found.append((parts[1].rstrip(":"), parts[3].split("/")[0]))
    return found


def ensure_cert(ip):
    with TLS_CERT_LOCK:
        if CERT.is_file() and KEY.is_file():
            return
        STATE.mkdir(parents=True, exist_ok=True)
        san = (
            "DNS:ps5.np.playstation.net,DNS:manuals.playstation.net,"
            "DNS:*.np.playstation.net,DNS:*.playstation.net,IP:" + ip
        )
        command = [
            "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
            "-days", "3650", "-keyout", str(KEY), "-out", str(CERT),
            "-subj", "/CN=ps5.np.playstation.net",
            "-addext", "subjectAltName=" + san,
        ]
        say("[cert] generating self-signed certificate for " + san)
        subprocess.run(command, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


# ---------------------------------------------------------------------------
# Station state and capture
# ---------------------------------------------------------------------------
class Station:
    def __init__(self, args):
        self.args = args
        self.lock = threading.Lock()
        self.run_counter = 0
        self.nonce = os.urandom(6).hex()
        self.active = {
            "phase": args.phase,
            "variant": args.variant,
            "changed_at": iso_now(),
        }
        self.recent = deque(maxlen=600)
        self.fast_next = None
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        CAPTURES.mkdir(parents=True, exist_ok=True)
        self.session_path = CAPTURES / ("session-" + stamp + ".jsonl")
        self.sink = self.session_path.open("a", encoding="utf-8")
        (STATE / "latest-session").write_text(str(self.session_path), encoding="utf-8")
        self.log(
            "session_start",
            argv=sys.argv,
            session=str(self.session_path),
            ip=args.ip,
            https_port=args.https_port,
            control_port=args.control_port,
        )

    def log(self, kind, **fields):
        record = {"kind": kind, "ts": time.time(), "iso": iso_now()}
        record.update(fields)
        line = json.dumps(record, ensure_ascii=False)
        advance = None
        with self.lock:
            self.sink.write(line + "\n")
            self.sink.flush()
            if kind == "beacon":
                self.recent.append(record)
                tag = record.get("tag")
                data = str(record.get("data") or "")
                if tag in ("KRECON_STAGE_PRE", "KRECON_STAGE_POST", "KRECON_CALL_WIN"):
                    keys = ("idx",) if tag == "KRECON_STAGE_PRE" else (("end",) if tag == "KRECON_STAGE_POST" else ("pr",))
                    for part in data.split("|"):
                        if part.startswith(keys[0] + "="):
                            try:
                                nxt = int(part[len(keys[0]) + 1:])
                                self.fast_next = nxt + 1 if keys[0] == "idx" else nxt
                            except ValueError:
                                pass
                            break
                if record.get("tag") == "VERDICT" and self.args.sweep_auto:
                    phase = self.active["phase"]
                    variant = self.active["variant"]
                    if record.get("phase") == phase and record.get("variant") == variant:
                        advance = (phase, variant)
        if advance:
            self.advance_after_verdict(*advance)

    def advance_after_verdict(self, phase, variant):
        """--sweep-auto: next guide load gets the next 04_sweep variant.

        Advancing only on a VERDICT means a crashed run (no verdict) retries
        the same variant instead of silently losing it.
        """
        order = [name for name in SWEEP_ORDER if name in PRESETS]
        if variant not in order:
            return
        nxt = order[(order.index(variant) + 1) % len(order)]
        with self.lock:
            self.active = {"phase": phase, "variant": nxt, "changed_at": iso_now()}
        self.log("arm", phase=phase, variant=nxt, auto=True)

    def arm(self, phase, variant):
        if phase not in PHASES:
            raise ValueError("unknown phase " + phase)
        if variant not in PRESETS:
            raise ValueError("unknown variant " + variant)
        with self.lock:
            self.active = {
                "phase": phase,
                "variant": variant,
                "changed_at": iso_now(),
            }
            self.fast_next = None
        self.log("arm", phase=phase, variant=variant)
        return self.active

    def rc_for_load(self, headers, ip):
        with self.lock:
            self.run_counter += 1
            run = "r%04d" % self.run_counter
            phase = self.active["phase"]
            variant = self.active["variant"]
            fast_next = self.fast_next

        config = dict(COMMON)
        config.update(PHASE_DEFAULTS.get(phase, {}))
        config.update(PRESETS.get(variant, {}))
        config.update(
            {
                "phase": phase,
                "variant": variant,
                "run": run,
                "panel": PHASE_DEFAULTS.get(phase, {}).get("panel", False),
                "autoReload": bool(self.args.sweep_auto and phase == "04_sweep"),
                "freeMode": PRESETS.get(variant, {}).get("freeMode", "style"),
                "addVariant": PRESETS.get(variant, {}).get("addVariant", "exact"),
                "nonce": self.nonce,
            }
        )
        config["earlyStringIndex"] = self.args.early_string
        config["earlyDashIndex"] = self.args.early_dash
        config["stageBiasCells"] = self.args.stage_bias
        config["winnerAnchor"] = self.args.winner_anchor
        config["carrierCount"] = self.args.carriers
        config["pairCount"] = self.args.pairs
        if config.get("fastAuto") and fast_next is not None:
            config["fastStart"] = fast_next

        ua = headers.get("User-Agent", "")
        self.log(
            "run_start",
            run=run,
            phase=phase,
            variant=variant,
            ip=ip,
            ua=ua,
            host=headers.get("Host", ""),
        )
        return run, config

    def status(self):
        with self.lock:
            active = dict(self.active)
            runs = self.run_counter
            recent = list(self.recent)
        last_beacon = recent[-1] if recent else None
        last_verdict = None
        for event in reversed(recent):
            if event.get("tag") == "VERDICT":
                last_verdict = event
                break
        return {
            "active": active,
            "runs": runs,
            "session": str(self.session_path),
            "last_beacon": last_beacon,
            "last_verdict": last_verdict,
            "recent": recent[-80:],
            "phases": PHASES,
            "variants": list(PRESETS.keys()),
        }

    def close(self):
        with self.lock:
            self.sink.close()


# ---------------------------------------------------------------------------
# DNS responder
# ---------------------------------------------------------------------------
def dns_parse_name(data, offset, depth=0):
    if depth > 16:
        raise ValueError("compression loop")
    labels = []
    while True:
        if offset >= len(data):
            raise ValueError("truncated name")
        length = data[offset]
        if length == 0:
            offset += 1
            break
        if length & 0xC0 == 0xC0:
            if offset + 2 > len(data):
                raise ValueError("truncated pointer")
            pointer = struct.unpack("!H", data[offset:offset + 2])[0] & 0x3FFF
            more, _ = dns_parse_name(data, pointer, depth + 1)
            labels.extend(more)
            offset += 2
            return labels, offset
        offset += 1
        if offset + length > len(data):
            raise ValueError("truncated label")
        labels.append(data[offset:offset + length])
        offset += length
    return labels, offset


def dns_reply(query, ip_bytes, empty=False):
    if len(query) < 12:
        return None
    transaction = query[:2]
    _, qend = dns_parse_name(query, 12)
    if qend + 4 > len(query):
        return None
    qtype = struct.unpack("!H", query[qend:qend + 2])[0]
    qclass = struct.unpack("!H", query[qend + 2:qend + 4])[0]
    answer_count = 0 if empty else 1
    response = bytearray()
    response += transaction
    response += struct.pack("!H", 0x8180)
    response += struct.pack("!H", 1)
    response += struct.pack("!H", answer_count)
    response += struct.pack("!H", 0)
    response += struct.pack("!H", 0)
    response += query[12:qend + 4]
    if answer_count:
        response += struct.pack("!H", 0xC00C)
        response += struct.pack("!H", 1)
        response += struct.pack("!H", 1)
        response += struct.pack("!I", 30)
        response += struct.pack("!H", 4)
        response += ip_bytes
    return bytes(response)


class DnsServer(threading.Thread):
    def __init__(self, station, ip, port, upstream, block_updates=True):
        super().__init__(daemon=True, name="dns")
        self.station = station
        self.ip_bytes = socket.inet_aton(ip)
        self.port = port
        self.upstream = upstream
        self.block_updates = block_updates
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.sock.bind(("0.0.0.0", port))

    def is_blocked(self, name):
        if not self.block_updates:
            return False
        for suffix in BLOCK_UPDATE_SUFFIXES:
            if name == suffix or name.endswith(b"." + suffix):
                return True
        return False

    def forward(self, query):
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            sock.settimeout(2.0)
            sock.sendto(query, (self.upstream, 53))
            response, _ = sock.recvfrom(4096)
            sock.close()
            return response
        except OSError:
            return None

    def run(self):
        say("[dns] listening on 0.0.0.0:%d, hijack -> %s, all other names blackholed" % (self.port, self.station.args.ip))
        if self.block_updates:
            say("[dns] update check blocked: %s" % ", ".join(s.decode() for s in BLOCK_UPDATE_SUFFIXES))
        while True:
            try:
                query, address = self.sock.recvfrom(4096)
            except OSError:
                return
            try:
                labels, qend = dns_parse_name(query, 12)
                name = b".".join(labels).lower()
                qtype = struct.unpack("!H", query[qend:qend + 2])[0] if qend + 4 <= len(query) else 0
                if name in HIJACK and qtype == 1:
                    self.sock.sendto(dns_reply(query, self.ip_bytes), address)
                    self.station.log("dns", name=name.decode(), type="A", action="hijack", ip=address[0])
                elif name in HIJACK and qtype == 28:
                    self.sock.sendto(dns_reply(query, self.ip_bytes, empty=True), address)
                    self.station.log("dns", name=name.decode(), type="AAAA", action="nodata", ip=address[0])
                else:
                    self.sock.sendto(dns_reply(query, self.ip_bytes, empty=True), address)
                    self.station.log(
                        "dns", name=name.decode(), type="A" if qtype == 1 else str(qtype),
                        action="blocked_update" if self.is_blocked(name) else "blackholed",
                        ip=address[0],
                    )
            except Exception as error:  # noqa: BLE001 - DNS must never die
                self.station.log("dns_error", error=str(error))


# ---------------------------------------------------------------------------
# HTTPS / HTTP handlers
# ---------------------------------------------------------------------------
class StationHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    server_version = "recon-station"

    def log_message(self, fmt, *args):
        pass

    @property
    def station(self):
        return self.server.station

    def send_bytes(self, status, body, content_type="text/plain; charset=utf-8", extra=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if extra:
            for key, value in extra.items():
                self.send_header(key, value)
        self.end_headers()
        if body:
            self.wfile.write(body)

    def send_json(self, status, payload):
        self.send_bytes(status, json.dumps(payload).encode("utf-8"), "application/json")

    def beacon(self, path, query):
        parts = urlsplit(path)
        tag = unquote(parts.path[len("/beacon/"):]) if parts.path.startswith("/beacon/") else "beacon"
        tag = tag.strip("/") or "beacon"
        length = 0
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length > 262144:
            self.send_bytes(413, b"too large")
            return
        body = self.rfile.read(length) if length else b""
        text = body.decode("utf-8", "replace")
        if not text:
            text = query.get("d", query.get("m", [""]))[0]
        run = query.get("run", ["?"])[0]
        try:
            seq = int(query.get("seq", ["0"])[0])
        except ValueError:
            seq = 0
        phase = query.get("phase", ["?"])[0]
        variant = query.get("variant", ["?"])[0]
        ua = self.headers.get("User-Agent", "")
        ip = self.client_address[0]
        self.station.log(
            "beacon",
            run=run,
            seq=seq,
            phase=phase,
            variant=variant,
            tag=tag,
            data=text,
            ip=ip,
            ua=ua,
            host=self.headers.get("Host", ""),
        )
        printable = text.replace("\n", " ")[:90]
        say("[beacon] %s %s %s %s" % (run, tag, ("seq=%d" % seq), printable))
        self.send_bytes(204, b"")

    def static_file(self, path):
        if path in ("/", "/index.html", "/launcher.html"):
            return AGENT / "index.html"
        if path.startswith("/agent/"):
            return safe_join(AGENT, path[len("/agent/"):])
        if path.startswith("/phases/"):
            return safe_join(AGENT / "phases", path[len("/phases/"):])
        if path.startswith("/document/") and "/ps5/" in path:
            rest = path.split("/ps5/", 1)[1]
            return self.static_file("/" + rest)
        suffix = pathlib.Path(path).suffix
        if not suffix or suffix in (".html", ".htm"):
            return AGENT / "index.html"
        return None

    def do_GET(self):
        parsed = urlsplit(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)
        if path.startswith("/beacon"):
            self.beacon(path, query)
            return
        if path == "/rc.js":
            run, config = self.station.rc_for_load(self.headers, self.client_address[0])
            body = ("window.RC = " + json.dumps(config) + ";\n").encode("utf-8")
            self.send_bytes(200, body, "application/javascript; charset=utf-8")
            return
        if path == "/ping":
            self.send_bytes(200, b"pong")
            return
        if path == "/status":
            self.send_json(200, self.station.status())
            return
        if path == "/runs":
            self.send_json(200, self.station.status())
            return
        if path == "/arm":
            self.arm(query)
            return
        if path == "/favicon.ico":
            self.send_bytes(404, b"")
            return
        target = self.static_file(path)
        if target and target.is_file():
            data = target.read_bytes()
            mime = MIME.get(target.suffix, "application/octet-stream")
            self.send_bytes(200, data, mime + "; charset=utf-8")
            return
        self.send_bytes(404, b"not found")

    def do_POST(self):
        parsed = urlsplit(self.path)
        if parsed.path.startswith("/beacon"):
            self.beacon(parsed.path, parse_qs(parsed.query))
            return
        if parsed.path == "/arm":
            self.arm(parse_qs(parsed.query))
            return
        self.send_bytes(404, b"not found")

    def arm(self, query):
        phase = query.get("phase", [""])[0]
        variant = query.get("variant", [""])[0]
        try:
            self.station.arm(phase, variant)
        except ValueError as error:
            self.send_json(400, {"ok": False, "error": str(error)})
            return
        if query.get("json", ["1"])[0] == "1":
            self.send_json(200, {"ok": True, "active": self.station.active})
        else:
            self.send_bytes(303, b"", extra={"Location": "/"})


def safe_join(base, relative):
    relative = unquote(relative)
    candidate = (base / relative).resolve()
    try:
        candidate.relative_to(base.resolve())
    except ValueError:
        return None
    return candidate


class RedirectHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"

    def log_message(self, fmt, *args):
        pass

    def do_GET(self):
        host = self.headers.get("Host", self.server.station.args.ip)
        if ":" in host:
            host = host.split(":", 1)[0]
        target = "https://" + host + self.path
        self.send_response(301)
        self.send_header("Location", target)
        self.send_header("Content-Length", "0")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()


CONTROL_HTML = """<!doctype html>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>PS5 14.23 recon station</title>
<style>
body{background:#101418;color:#d9e2ec;font:14px/1.45 system-ui,sans-serif;margin:0;padding:18px}
h1{font-size:18px;margin:0 0 4px} .muted{color:#7b8794;font-size:12px}
.card{background:#182028;border:1px solid #2b3947;border-radius:10px;padding:12px;margin:12px 0}
button{background:#20303f;color:#d9e2ec;border:1px solid #3d566e;border-radius:7px;padding:7px 10px;margin:3px;cursor:pointer}
button.on{background:#1c7c4a;border-color:#37d67a}
button:hover{background:#2a4054}
select{background:#20303f;color:#d9e2ec;border:1px solid #3d566e;border-radius:7px;padding:7px}
code,pre{font-family:ui-monospace,monospace;font-size:12px}
#log{white-space:pre-wrap;max-height:340px;overflow:auto;background:#0b0f13;padding:10px;border-radius:8px}
.pass{color:#4ade80}.fail{color:#f87171}
</style>
<h1>PS5 14.23 recon station</h1>
<div class="muted">Arm a phase, then open/reload the User's Guide. Every page load gets a fresh run id.</div>

<div class="card">
  <div>Active: <b id="active">?</b> &nbsp; <span class="muted">runs: <span id="runs">0</span></span></div>
  <div id="phases"></div>
  <div style="margin-top:8px">Variant:
    <select id="variant"></select>
    <button onclick="arm()">Arm phase + variant</button>
  </div>
</div>

<div class="card">
  <div>Last verdict: <b id="verdict">none yet</b></div>
  <div class="muted" id="session"></div>
  <pre id="log"></pre>
</div>

<script>
let data=null;
function q(id){return document.getElementById(id)}
async function refresh(){
  try{
    data=await (await fetch('/status?_='+Date.now())).json();
    q('active').textContent=data.active.phase+' / '+data.active.variant;
    q('runs').textContent=data.runs;
    q('session').textContent=data.session;
    if(!q('phases').dataset.built){
      q('phases').innerHTML=data.phases.map(p=>'<button data-phase="'+p+'" onclick="pick(\\''+p+'\\')">'+p+'</button>').join('');
      q('variant').innerHTML=data.variants.map(v=>'<option>'+v+'</option>').join('');
      q('phases').dataset.built='1';
    }
    document.querySelectorAll('#phases button').forEach(b=>b.classList.toggle('on',b.dataset.phase===data.active.phase));
    q('variant').value=data.active.variant;
    const v=data.last_verdict;
    q('verdict').textContent=v?(v.data||''):'none yet';
    q('verdict').className=v?(String(v.data).includes('OK')?'pass':'fail'):'';
    q('log').textContent=(data.recent||[]).slice().reverse().map(e=>{
      const stamp=new Date(e.ts*1000).toLocaleTimeString();
      return stamp+'  '+(e.run||'')+'  '+(e.tag||e.kind)+'  '+(e.data||'').slice(0,180);
    }).join('\\n');
  }catch(e){q('active').textContent='station unreachable';}
}
let picked=null;
function pick(p){picked=p;q('variant').value=data.active.variant;document.querySelectorAll('#phases button').forEach(b=>b.classList.toggle('on',b.dataset.phase===p))}
async function arm(){
  const phase=picked||data.active.phase, variant=q('variant').value;
  await fetch('/arm?phase='+encodeURIComponent(phase)+'&variant='+encodeURIComponent(variant),{method:'POST'});
  picked=null; refresh();
}
refresh(); setInterval(refresh,2000);
</script>
"""


class ControlHandler(StationHandler):
    def do_GET(self):
        parsed = urlsplit(self.path)
        if parsed.path == "/":
            self.send_bytes(200, CONTROL_HTML.encode("utf-8"), "text/html; charset=utf-8")
            return
        if parsed.path == "/status":
            self.send_json(200, self.station.status())
            return
        if parsed.path == "/arm":
            self.arm(parse_qs(parsed.query))
            return
        self.send_bytes(404, b"not found")

    def do_POST(self):
        parsed = urlsplit(self.path)
        if parsed.path == "/arm":
            self.arm(parse_qs(parsed.query))
            return
        self.send_bytes(404, b"not found")


# ---------------------------------------------------------------------------
# Entry
# ---------------------------------------------------------------------------
def main():
    parser = argparse.ArgumentParser(description="PS5 14.23 recon station")
    parser.add_argument("--phase", default="02_reclaim", choices=PHASES)
    parser.add_argument("--variant", default="exact", choices=sorted(PRESETS))
    parser.add_argument("--ip", default=None, help="LAN IP the console should reach (default: auto)")
    parser.add_argument("--https-port", type=int, default=443)
    parser.add_argument("--http-port", type=int, default=80)
    parser.add_argument("--control-port", type=int, default=8081)
    parser.add_argument("--dns-port", type=int, default=53)
    parser.add_argument("--upstream-dns", default="8.8.8.8")
    parser.add_argument("--no-dns", action="store_true")
    parser.add_argument(
        "--allow-updates",
        action="store_true",
        help="do not sinkhole the console's firmware update check (default: block it)",
    )
    parser.add_argument("--no-http", action="store_true", help="disable the port-80 redirect")
    parser.add_argument("--no-control", action="store_true")
    parser.add_argument("--cert", default=None)
    parser.add_argument("--key", default=None)
    parser.add_argument("--sweep-auto", action="store_true", help="auto-reload 04_sweep after each verdict")
    parser.add_argument("--carriers", type=int, default=300)
    parser.add_argument("--pairs", type=int, default=800)
    parser.add_argument("--early-string", type=int, default=1523)
    parser.add_argument("--early-dash", type=int, default=1527)
    parser.add_argument("--stage-bias", type=int, default=11)
    parser.add_argument("--winner-anchor", type=int, default=41)
    args = parser.parse_args()

    args.ip = args.ip or detect_ip()
    ensure_cert(args.ip)
    cert = args.cert or str(CERT)
    key = args.key or str(KEY)

    station = Station(args)

    https = ThreadingHTTPServer(("0.0.0.0", args.https_port), StationHandler)
    https.daemon_threads = True
    https.station = station
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(certfile=cert, keyfile=key)
    https.socket = context.wrap_socket(https.socket, server_side=True)

    servers = [https]
    if not args.no_http and args.http_port:
        redirect = ThreadingHTTPServer(("0.0.0.0", args.http_port), RedirectHandler)
        redirect.daemon_threads = True
        redirect.station = station
        servers.append(redirect)
    if not args.no_control and args.control_port:
        control = ThreadingHTTPServer(("0.0.0.0", args.control_port), ControlHandler)
        control.daemon_threads = True
        control.station = station
        servers.append(control)

    if not args.no_dns:
        try:
            dns = DnsServer(
                station, args.ip, args.dns_port, args.upstream_dns,
                block_updates=not args.allow_updates,
            )
        except OSError as error:
            say("[dns] cannot bind 0.0.0.0:%d: %s" % (args.dns_port, error))
            say("      run the station with sudo, forward UDP 53 on your router to this host,")
            say("      or pass --no-dns if the hijack is handled elsewhere.")
            station.close()
            raise SystemExit(2)
        dns.start()

    say("")
    say("=== PS5 14.23 RECON STATION ===")
    say("LAN IP          : %s" % args.ip)
    say("HTTPS           : https://ps5.np.playstation.net/  (port %d)" % args.https_port)
    say("Control panel   : http://%s:%d/" % (args.ip, args.control_port))
    say("Session capture : %s" % station.session_path)
    say("Active          : %s / %s" % (station.active["phase"], station.active["variant"]))
    say("")
    say("Set the PS5's DNS server to %s, then open the User's Guide." % args.ip)
    others = [item for item in lan_addresses() if item[1] != args.ip]
    if others:
        say("Other IPv4 addresses on this host: " + ", ".join("%s=%s" % item for item in others))
        say("If the console cannot reach %s, restart with --ip <the right one>." % args.ip)
    say("Accept the certificate warning once. Press Ctrl-C here to stop.")
    say("")

    try:
        for server in servers[1:]:
            threading.Thread(target=server.serve_forever, daemon=True).start()
        servers[0].serve_forever()
    except KeyboardInterrupt:
        say("\n[station] stopping")
    finally:
        for server in servers:
            try:
                server.shutdown()
                server.server_close()
            except Exception:
                pass
        station.log("session_stop")
        station.close()


if __name__ == "__main__":
    main()
