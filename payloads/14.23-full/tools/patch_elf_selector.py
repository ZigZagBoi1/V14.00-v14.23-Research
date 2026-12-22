#!/usr/bin/env python3
"""Reproduce the three-byte 14.23 ELF candidate from PR #415's original ELF."""

import argparse
import hashlib
from pathlib import Path

ORIGINAL_SHA256 = "414b08604a058c6a464b13bdbc43b1cc200096bdbd1b16412b31c360e3856b84"
PATCHED_SHA256 = "8e38f8ad0c7e4ebab399c80db11a659496e0ca7420d0bcb0986b667150533dbb"
PATCH_OFFSETS = (0xAB3A, 0x2282A, 0x3C06A)


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path, help="PR #415 original 14.20 elfldr.elf")
    parser.add_argument("output", type=Path, help="new 14.23 candidate ELF path")
    args = parser.parse_args()

    if args.original.resolve() == args.output.resolve():
        parser.error("output must be a separate file")
    if args.output.exists():
        parser.error("output already exists; will not overwrite it")

    original = args.original.read_bytes()
    if sha256(original) != ORIGINAL_SHA256:
        parser.error("input SHA-256 does not match PR #415's original ELF")

    patched = bytearray(original)
    for offset in PATCH_OFFSETS:
        if patched[offset] != 0x22:
            parser.error(f"unexpected byte at 0x{offset:x}")
        patched[offset] = 0x23

    if sha256(patched) != PATCHED_SHA256:
        parser.error("patched ELF SHA-256 does not match the successful trial")

    args.output.write_bytes(patched)
    print(f"wrote {len(patched)} bytes: {args.output}")
    print(f"SHA-256 {PATCHED_SHA256}")


if __name__ == "__main__":
    main()
