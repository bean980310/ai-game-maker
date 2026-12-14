"""In-memory TCG online room relay.

Clients exchange external commands through this small HTTP relay. The game
kernel stays deterministic on both sides; the server only stores/forwards
events. A shared deployment can run this service and point the app at it.
"""

from __future__ import annotations

import secrets
import time
from dataclasses import dataclass, field
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/v1/tcg/rooms", tags=["tcg-online"])

ROOM_TTL_SECONDS = 2 * 60 * 60


@dataclass
class Room:
    code: str
    created_at: float
    players: dict[str, str] = field(default_factory=dict)
    spectators: list[str] = field(default_factory=list)
    events: list[dict[str, Any]] = field(default_factory=list)
    next_id: int = 1


ROOMS: dict[str, Room] = {}


class PlayerPayload(BaseModel):
    name: str = Field(default="플레이어", max_length=40)
    role: str = Field(default="player", max_length=12)


class EventPayload(BaseModel):
    player: str = Field(min_length=1, max_length=16)
    event: dict[str, Any]


def _cleanup() -> None:
    cutoff = time.monotonic() - ROOM_TTL_SECONDS
    for code in [code for code, room in ROOMS.items() if room.created_at < cutoff]:
        ROOMS.pop(code, None)


def _room(code: str) -> Room:
    _cleanup()
    room = ROOMS.get(code.upper())
    if room is None:
        raise HTTPException(status_code=404, detail="room not found")
    return room


def _append(room: Room, player: str, event: dict[str, Any]) -> int:
    event_id = room.next_id
    room.next_id += 1
    room.events.append(
        {
            "id": event_id,
            "player": player,
            "event": event,
            "at": int(time.time() * 1000),
        }
    )
    if len(room.events) > 2000:
        room.events = room.events[-2000:]
    return event_id


@router.post("")
def create_room(payload: PlayerPayload) -> dict[str, Any]:
    _cleanup()
    code = secrets.token_hex(3).upper()
    room = Room(code=code, created_at=time.monotonic(), players={"p1": payload.name})
    ROOMS[code] = room
    return {"room": code, "player": "p1", "role": "player", "players": room.players}


@router.post("/{code}/join")
def join_room(code: str, payload: PlayerPayload) -> dict[str, Any]:
    room = _room(code)
    if payload.role == "spectator":
        if len(room.spectators) >= 8:
            raise HTTPException(status_code=409, detail="spectator limit reached")
        room.spectators.append(payload.name)
        _append(
            room,
            "spectator",
            {"type": "joined", "player": "spectator", "name": payload.name},
        )
        return {
            "room": room.code,
            "player": "spectator",
            "role": "spectator",
            "players": room.players,
            "spectators": room.spectators,
        }
    if "p1" not in room.players:
        player = "p1"
    elif "p2" not in room.players:
        player = "p2"
    else:
        raise HTTPException(status_code=409, detail="room is full")
    room.players[player] = payload.name
    _append(room, player, {"type": "joined", "player": player, "name": payload.name})
    return {
        "room": room.code,
        "player": player,
        "role": "player",
        "players": room.players,
        "spectators": room.spectators,
    }


@router.get("/{code}")
def room_info(code: str) -> dict[str, Any]:
    room = _room(code)
    return {
        "room": room.code,
        "players": room.players,
        "spectators": room.spectators,
    }


@router.post("/{code}/events")
def send_event(code: str, payload: EventPayload) -> dict[str, int]:
    room = _room(code)
    if payload.player not in room.players and payload.player != "spectator":
        raise HTTPException(status_code=403, detail="player is not in this room")
    event_id = _append(room, payload.player, payload.event)
    return {"id": event_id}


@router.get("/{code}/events")
def poll_events(code: str, since: int = 0) -> dict[str, Any]:
    room = _room(code)
    events = [event for event in room.events if event["id"] > since]
    return {
        "events": events,
        "players": room.players,
        "spectators": room.spectators,
    }
