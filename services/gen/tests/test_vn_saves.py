from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_vn_save_round_trip(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("AIGM_VN_SAVE_DIR", str(tmp_path))
    payload = {
        "name": "첫 세이브",
        "savedAt": 123,
        "save": {"version": 1, "savedAt": 123, "state": {"nodeId": "n-1"}},
    }
    put = client.put("/api/v1/vn/saves/project-1/slot-1", json=payload)
    assert put.status_code == 200
    assert put.json()["id"] == "slot-1"

    listing = client.get("/api/v1/vn/saves/project-1")
    assert listing.status_code == 200
    slots = listing.json()
    assert len(slots) == 1
    assert slots[0]["name"] == "첫 세이브"
    assert slots[0]["save"]["state"]["nodeId"] == "n-1"

    deleted = client.delete("/api/v1/vn/saves/project-1/slot-1")
    assert deleted.status_code == 200
    assert client.get("/api/v1/vn/saves/project-1").json() == []


def test_vn_save_rejects_invalid_ids(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("AIGM_VN_SAVE_DIR", str(tmp_path))
    response = client.put(
        "/api/v1/vn/saves/..%2Fescape/slot-1",
        json={"name": "x", "savedAt": 1, "save": {}},
    )
    assert response.status_code in {400, 404}
