import type { WorldState } from "@aigm/engine";
import { getTrpgState } from "./runtime";
import type { TrpgView } from "./types";

export function selectTrpgView(world: WorldState): TrpgView {
  const state = getTrpgState(world);
  return {
    status: state.status,
    scene: state.scene,
    character: {
      ...state.character,
      inventory: [...state.character.inventory],
    },
    lastRoll: state.lastRoll,
    history: state.history.map((roll) => ({ ...roll })),
    log: [...state.log],
  };
}
