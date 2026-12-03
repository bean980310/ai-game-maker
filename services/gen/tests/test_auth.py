from fastapi.testclient import TestClient

import app.main as main_module
from app.main import app

client = TestClient(app)


def test_token_is_required_when_configured(monkeypatch) -> None:
    monkeypatch.setattr(main_module, "SIDECAR_TOKEN", "test-token")
    assert client.get("/health").status_code == 401
    assert client.get("/api/v1/capabilities").status_code == 401
    ok = client.get("/health", headers={"authorization": "Bearer test-token"})
    assert ok.status_code == 200


def test_service_stays_open_without_a_token(monkeypatch) -> None:
    monkeypatch.setattr(main_module, "SIDECAR_TOKEN", "")
    assert client.get("/health").status_code == 200
