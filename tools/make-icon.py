#!/usr/bin/env python3
"""Generate the source app icon (1024x1024 PNG) without external deps.

Run: python3 tools/make-icon.py
Then: pnpm --filter @aigm/desktop tauri icon tools/icon-source.png
"""

from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

SIZE = 1024
RADIUS = SIZE * 0.225
STROKE = SIZE * 0.075


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def rounded_rect_sdf(x: float, y: float, half: float, radius: float) -> float:
    qx = abs(x - SIZE / 2) - (half - radius)
    qy = abs(y - SIZE / 2) - (half - radius)
    outside = math.hypot(max(qx, 0.0), max(qy, 0.0))
    inside = min(max(qx, qy), 0.0)
    return outside + inside - radius


def segment_sdf(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    abx, aby = bx - ax, by - ay
    apx, apy = px - ax, py - ay
    denom = abx * abx + aby * aby
    t = 0.0 if denom == 0 else max(0.0, min(1.0, (apx * abx + apy * aby) / denom))
    return math.hypot(apx - abx * t, apy - aby * t)


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def build_pixels() -> bytearray:
    raw = bytearray()
    half = SIZE / 2

    # "A" glyph in normalized coordinates.
    apex = (SIZE * 0.50, SIZE * 0.27)
    left = (SIZE * 0.29, SIZE * 0.74)
    right = (SIZE * 0.71, SIZE * 0.74)
    bar_y = SIZE * 0.585
    bar_half = SIZE * 0.088

    for y in range(SIZE):
        raw.append(0)  # PNG filter: none
        for x in range(SIZE):
            px, py = x + 0.5, y + 0.5

            shape_d = rounded_rect_sdf(px, py, half, RADIUS)
            shape_a = smoothstep(1.4, -0.6, shape_d)

            # Diagonal mint gradient.
            t = max(0.0, min(1.0, (px / SIZE) * 0.55 + (py / SIZE) * 0.45))
            r = lerp(0.72, 0.20, t)
            g = lerp(0.99, 0.62, t)
            b = lerp(0.82, 0.43, t)

            # Glyph: two legs plus crossbar, rounded caps.
            glyph_d = min(
                segment_sdf(px, py, *apex, *left),
                segment_sdf(px, py, *apex, *right),
                abs(py - bar_y) - bar_half if px <= SIZE * 0.62 else 1e9,
            ) - STROKE
            glyph_a = smoothstep(1.2, -0.6, glyph_d) * shape_a

            if glyph_a > 0:
                r, g, b = lerp(r, 0.016, glyph_a), lerp(g, 0.071, glyph_a), lerp(b, 0.051, glyph_a)

            alpha = int(round(shape_a * 255))
            raw.extend(
                (
                    int(round(r * 255)),
                    int(round(g * 255)),
                    int(round(b * 255)),
                    alpha,
                )
            )
    return raw


def chunk(kind: bytes, payload: bytes) -> bytes:
    return (
        struct.pack(">I", len(payload))
        + kind
        + payload
        + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)
    )


def main() -> None:
    pixels = build_pixels()
    header = struct.pack(">IIBBBBB", SIZE, SIZE, 8, 6, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(bytes(pixels), 9))
        + chunk(b"IEND", b"")
    )
    out = Path(__file__).with_name("icon-source.png")
    out.write_bytes(png)
    print(f"wrote {out} ({len(png):,} bytes)")


if __name__ == "__main__":
    main()
