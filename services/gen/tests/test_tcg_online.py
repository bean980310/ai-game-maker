from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_room_create_join_and_relay() -> None:
    created = client.post("/api/v1/tcg/rooms", json={"name": "호스트"})
    assert created.status_code == 200
    room = created.json()["room"]
    assert created.json()["player"] == "p1"

    joined = client.post(f"/api/v1/tcg/rooms/{room}/join", json={"name": "게스트"})
    assert joined.status_code == 200
    assert joined.json()["player"] == "p2"

    sent = client.post(
        f"/api/v1/tcg/rooms/{room}/events",
        json={"player": "p1", "event": {"type": "command", "command": {"type": "tcg.endTurn"}}},
    )
    assert sent.status_code == 200

    polled = client.get(f"/api/v1/tcg/rooms/{room}/events", params={"since": 0})
    assert polled.status_code == 200
    events = polled.json()["events"]
    assert any(event["event"]["type"] == "joined" for event in events)
    assert any(event["event"]["type"] == "command" for event in events)
    assert polled.json()["players"]["p2"] == "게스트"


def test_spectator_can_join_and_poll() -> None:
    created = client.post("/api/v1/tcg/rooms", json={"name": "호스트"})
    room = created.json()["room"]
    client.post(f"/api/v1/tcg/rooms/{room}/join", json={"name": "게스트"})
    spectator = client.post(
        f"/api/v1/tcg/rooms/{room}/join",
        json={"name": "관전자", "role": "spectator"},
    )
    assert spectator.status_code == 200
    assert spectator.json()["player"] == "spectator"
    assert spectator.json()["role"] == "spectator"
    polled = client.get(f"/api/v1/tcg/rooms/{room}/events", params={"since": 0})
    assert polled.json()["spectators"] == ["관전자"]


def test_room_rejects_unknown_players() -> None:
    created = client.post("/api/v1/tcg/rooms", json={"name": "호스트"})
    room = created.json()["room"]
    response = client.post(
        f"/api/v1/tcg/rooms/{room}/events",
        json={"player": "p9", "event": {"type": "command"}},
    )
    assert response.status_code == 403
    assert client.get("/api/v1/tcg/rooms/NOPE/events").status_code == 404
