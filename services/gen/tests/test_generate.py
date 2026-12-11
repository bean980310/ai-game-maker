import base64
import io

from fastapi.testclient import TestClient
from PIL import Image

from app.generators import generate_image, generate_music, generate_sfx, generate_voice
from app.main import app

client = TestClient(app)

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def test_image_is_deterministic_png() -> None:
    first, first_seed = generate_image("night rooftop", width=320, height=180, seed=5)
    second, second_seed = generate_image("night rooftop", width=320, height=180, seed=5)
    assert first == second
    assert first_seed == second_seed == 5
    assert first.startswith(PNG_SIGNATURE)
    with Image.open(io.BytesIO(first)) as image:
        assert image.size == (320, 180)
        assert image.format == "PNG"


def test_voice_is_deterministic_wav() -> None:
    first, seed = generate_voice("안녕하세요", voice="lina")
    second, seed_again = generate_voice("안녕하세요", voice="lina")
    assert first == second
    assert seed == seed_again
    assert first[:4] == b"RIFF"
    assert first[8:12] == b"WAVE"


def test_music_is_deterministic_wav() -> None:
    first, _ = generate_music("calm night", seconds=1.0, seed=11)
    second, _ = generate_music("calm night", seconds=1.0, seed=11)
    assert first == second
    assert first[:4] == b"RIFF"


def test_sfx_is_deterministic_wav() -> None:
    first, seed = generate_sfx("click", seconds=0.3, seed=7)
    second, seed_again = generate_sfx("click", seconds=0.3, seed=7)
    assert first == second
    assert seed == seed_again
    assert first[:4] == b"RIFF"


def test_image_endpoint_returns_base64_png() -> None:
    response = client.post(
        "/api/v1/generate/image",
        json={"prompt": "별빛 옥상", "width": 160, "height": 90},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["kind"] == "image"
    assert body["mime"] == "image/png"
    assert body["provider"] == "mock"
    data = base64.b64decode(body["data"])
    assert data.startswith(PNG_SIGNATURE)
    assert body["bytes"] == len(data)


def test_voice_and_music_endpoints() -> None:
    voice = client.post("/api/v1/generate/voice", json={"text": "hello", "voice": "noah"})
    assert voice.status_code == 200
    assert base64.b64decode(voice.json()["data"])[:4] == b"RIFF"

    music = client.post("/api/v1/generate/music", json={"prompt": "intro", "seconds": 1})
    assert music.status_code == 200
    assert base64.b64decode(music.json()["data"])[:4] == b"RIFF"

    sfx = client.post("/api/v1/generate/sfx", json={"prompt": "click", "seconds": 0.3})
    assert sfx.status_code == 200
    assert sfx.json()["kind"] == "sfx"
    assert base64.b64decode(sfx.json()["data"])[:4] == b"RIFF"


def test_generation_validation() -> None:
    assert client.post("/api/v1/generate/image", json={"prompt": ""}).status_code == 422
    assert (
        client.post("/api/v1/generate/image", json={"prompt": "x", "width": 1}).status_code == 422
    )
    assert client.post("/api/v1/generate/voice", json={"text": ""}).status_code == 422
