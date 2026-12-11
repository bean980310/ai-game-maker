"""Deterministic placeholder generators.

These produce real PNG/WAV bytes so the job queue, asset store and UI can be
tested end to end without ComfyUI, API keys or a GPU. S5 swaps in real
providers behind the same response contract.
"""

from __future__ import annotations

import hashlib
import io
import math
import random
import struct
import wave

from PIL import Image, ImageDraw

MOCK_PROVIDER = "mock"
MOCK_IMAGE_MODEL = "placeholder-image-v1"
MOCK_VOICE_MODEL = "placeholder-voice-v1"
MOCK_MUSIC_MODEL = "placeholder-music-v1"
MOCK_SFX_MODEL = "placeholder-sfx-v1"

IMAGE_MIME = "image/png"
AUDIO_MIME = "audio/wav"


def prompt_seed(value: str) -> int:
    return int.from_bytes(hashlib.sha256(value.encode("utf-8")).digest()[:4], "big")


def _palette(seed: int) -> tuple[tuple[int, int, int], ...]:
    rng = random.Random(seed)
    base_hue = rng.random()
    colors: list[tuple[int, int, int]] = []
    for index in range(3):
        hue = (base_hue + index * 0.16) % 1.0
        colors.append(_hsv_to_rgb(hue, 0.45, 0.42 + index * 0.16))
    return tuple(colors)


def _hsv_to_rgb(hue: float, saturation: float, value: float) -> tuple[int, int, int]:
    h = hue * 6.0
    sector = int(h)
    fraction = h - sector
    p = value * (1.0 - saturation)
    q = value * (1.0 - saturation * fraction)
    t = value * (1.0 - saturation * (1.0 - fraction))
    r, g, b = [
        (value, t, p),
        (q, value, p),
        (p, value, t),
        (p, q, value),
        (t, p, value),
        (value, p, q),
    ][sector % 6]
    return (int(r * 255), int(g * 255), int(b * 255))


def generate_image(
    prompt: str,
    width: int = 960,
    height: int = 540,
    seed: int | None = None,
) -> tuple[bytes, int]:
    """Vertical gradient + deterministic translucent shapes."""
    resolved_seed = seed if seed is not None else prompt_seed(prompt)
    rng = random.Random(resolved_seed)
    top, middle, bottom = _palette(resolved_seed)

    gradient = Image.new("RGB", (48, 27))
    pixels = gradient.load()
    assert pixels is not None
    for y in range(27):
        t = y / 26.0
        if t < 0.55:
            color = _mix(top, middle, t / 0.55)
        else:
            color = _mix(middle, bottom, (t - 0.55) / 0.45)
        for x in range(48):
            pixels[x, y] = color

    image = gradient.resize((width, height), Image.Resampling.BICUBIC)
    draw = ImageDraw.Draw(image, "RGBA")

    horizon = int(height * rng.uniform(0.58, 0.7))
    draw.rectangle([0, horizon, width, height], fill=(8, 12, 18, 70))
    for _ in range(14):
        radius = rng.randint(max(6, height // 40), max(8, height // 10))
        x = rng.randint(0, width)
        y = rng.randint(0, height)
        color = rng.choice((top, middle, bottom))
        draw.ellipse(
            [x - radius, y - radius, x + radius, y + radius],
            fill=(*color, rng.randint(28, 64)),
        )

    for index in range(3):
        band_y = int(height * (0.12 + index * 0.06))
        draw.rectangle(
            [0, band_y, width, band_y + max(1, height // 180)],
            fill=(255, 255, 255, 10 + index * 6),
        )

    buffer = io.BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    return buffer.getvalue(), resolved_seed


def _mix(
    first: tuple[int, int, int],
    second: tuple[int, int, int],
    t: float,
) -> tuple[int, int, int]:
    return (
        int(first[0] + (second[0] - first[0]) * t),
        int(first[1] + (second[1] - first[1]) * t),
        int(first[2] + (second[2] - first[2]) * t),
    )


def generate_voice(
    text: str,
    voice: str = "default",
    speed: float = 1.0,
) -> tuple[bytes, int]:
    """Syllable-stepped sine tone. Placeholder for real TTS."""
    resolved_seed = prompt_seed(f"{voice}|{speed:.2f}|{text}")
    safe_speed = min(max(speed, 0.5), 2.0)
    duration = min(max(len(text) * 0.045, 0.6), 5.0) / safe_speed
    sample_rate = 22_050
    total_samples = int(sample_rate * duration)
    base = 150 + (resolved_seed % 90)

    frames = bytearray()
    for index in range(total_samples):
        t = index / sample_rate
        attack = min(1.0, t * 10.0)
        release = min(1.0, (duration - t) * 10.0)
        envelope = max(0.0, min(attack, release))
        syllable = int(t / 0.16)
        pitch = base + (syllable % 5) * 16 + (resolved_seed % 7)
        sample = math.sin(2.0 * math.pi * pitch * t)
        sample += 0.35 * math.sin(2.0 * math.pi * pitch * 2.0 * t)
        frames += struct.pack("<h", int(9_000 * envelope * sample / 1.35))

    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(sample_rate)
        handle.writeframes(bytes(frames))
    return buffer.getvalue(), resolved_seed


def generate_sfx(
    prompt: str,
    seconds: float = 0.6,
    seed: int | None = None,
) -> tuple[bytes, int]:
    """Short deterministic noise/tone burst. Placeholder for real SFX."""
    resolved_seed = seed if seed is not None else prompt_seed(prompt)
    rng = random.Random(resolved_seed)
    duration = min(max(seconds, 0.1), 2.0)
    sample_rate = 22_050
    total_samples = int(sample_rate * duration)
    base = 220.0 + (resolved_seed % 660)

    frames = bytearray()
    for index in range(total_samples):
        t = index / sample_rate
        progress = t / duration
        envelope = (1.0 - progress) ** 2
        noise = rng.uniform(-1.0, 1.0)
        tone = math.sin(2.0 * math.pi * base * t) * (1.0 - progress)
        sample = 0.6 * noise + 0.4 * tone
        frames += struct.pack("<h", int(10_000 * envelope * sample))

    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(sample_rate)
        handle.writeframes(bytes(frames))
    return buffer.getvalue(), resolved_seed


def generate_music(
    prompt: str,
    seconds: float = 4.0,
    seed: int | None = None,
) -> tuple[bytes, int]:
    """Short looping chord pad. Placeholder for real music generation."""
    resolved_seed = seed if seed is not None else prompt_seed(prompt)
    rng = random.Random(resolved_seed)
    duration = min(max(seconds, 1.0), 12.0)
    sample_rate = 22_050
    total_samples = int(sample_rate * duration)
    root = rng.choice((110.0, 123.47, 130.81, 146.83))
    chord = (root, root * 1.25, root * 1.5)

    frames = bytearray()
    for index in range(total_samples):
        t = index / sample_rate
        fade = min(1.0, t * 2.0) * min(1.0, (duration - t) * 2.0)
        sample = sum(math.sin(2.0 * math.pi * freq * t) for freq in chord) / 3.0
        sample += 0.2 * math.sin(2.0 * math.pi * (root * 0.5) * t)
        tremolo = 0.85 + 0.15 * math.sin(2.0 * math.pi * 0.35 * t)
        frames += struct.pack("<h", int(8_000 * fade * tremolo * sample))

    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(sample_rate)
        handle.writeframes(bytes(frames))
    return buffer.getvalue(), resolved_seed
