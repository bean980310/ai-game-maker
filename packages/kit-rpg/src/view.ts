import type { WorldState } from "@aigm/engine";
import { getRpgState } from "./runtime";
import type { RpgView } from "./types";

export function selectRpgView(world: WorldState): RpgView {
  const state = getRpgState(world);
  return {
    status: state.status,
    turn: state.turn,
    player: { ...state.player },
    enemy: { ...state.enemy },
    inventory: state.inventory.map((item) => ({ ...item })),
    log: [...state.log],
  };
}
