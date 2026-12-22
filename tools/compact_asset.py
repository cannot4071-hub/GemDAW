#!/usr/bin/env python3
"""Generate a compact JavaScript asset without changing its runtime behavior."""

import sys
from pathlib import Path


def compact(text: str) -> str:
    out = []
    i = 0
    quote = None
    line_comment = False
    block_comment = False
    while i < len(text):
        c = text[i]
        n = text[i + 1] if i + 1 < len(text) else ""
        if line_comment:
            if c == "\n":
                line_comment = False
                out.append("\n")
            i += 1
            continue
        if block_comment:
            if c == "*" and n == "/":
                block_comment = False
                i += 2
            else:
                i += 1
            continue
        if quote:
            out.append(c)
            if c == "\\" and i + 1 < len(text):
                out.append(n)
                i += 2
                continue
            if c == quote:
                quote = None
            i += 1
            continue
        if c in "'\"`":
            quote = c
            out.append(c)
            i += 1
            continue
        if c == "/" and n == "/":
            line_comment = True
            i += 2
            continue
        if c == "/" and n == "*":
            block_comment = True
            i += 2
            continue
        if c.isspace():
            while i < len(text) and text[i].isspace():
                i += 1
            if out and i < len(text):
                previous = out[-1]
                following = text[i]
                if previous.isalnum() or previous in "_$" or following.isalnum() or following in "_$":
                    out.append(" ")
            continue
        out.append(c)
        i += 1
    return "".join(out).strip() + "\n"


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: compact_asset.py <asset.js>")
    path = Path(sys.argv[1])
    path.write_text(compact(path.read_text()), encoding="utf-8")
