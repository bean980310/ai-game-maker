from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_root_points_at_health() -> None:
    response = client.get("/")
    assert response.status_code == 200
    assert response.json()["health"] == "/health"


def test_health_contract() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "aigm-gen"
    assert body["startedAt"]
    assert body["uptimeS"] >= 0


def test_capability_slots() -> None:
    response = client.get("/api/v1/capabilities")
    assert response.status_code == 200
    body = response.json()
    kinds = {item["kind"] for item in body["capabilities"]}
    assert kinds == {"llm", "image", "tts", "audio", "sfx", "script"}
