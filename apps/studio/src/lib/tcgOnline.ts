import { invoke } from "@tauri-apps/api/core";

export type OnlinePlayer = "p1" | "p2" | "spectator";
export type OnlineRole = "player" | "spectator";

export interface OnlineRoom {
  room: string;
  player: OnlinePlayer;
  role?: OnlineRole;
  players: Record<string, string>;
  spectators?: string[];
}

export interface OnlineEvent {
  id: number;
  player: string;
  event: { type: string; [key: string]: unknown };
  at: number;
}

export interface OnlinePoll {
  events: OnlineEvent[];
  players: Record<string, string>;
}

export function createOnlineRoom(name: string): Promise<OnlineRoom> {
  return invoke<OnlineRoom>("tcg_online_create", { name });
}

export function joinOnlineRoom(
  room: string,
  name: string,
  role: OnlineRole = "player",
): Promise<OnlineRoom> {
  return invoke<OnlineRoom>("tcg_online_join", { room, name, role });
}

export function sendOnlineEvent(
  room: string,
  player: OnlinePlayer,
  event: Record<string, unknown>,
): Promise<{ id: number }> {
  return invoke<{ id: number }>("tcg_online_send", { room, player, event });
}

export function pollOnlineEvents(room: string, since: number): Promise<OnlinePoll> {
  return invoke<OnlinePoll>("tcg_online_poll", { room, since });
}
