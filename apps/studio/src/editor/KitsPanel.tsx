import type { Project } from "@aigm/schema";
import { useState } from "react";
import { RpgPanel } from "./RpgPanel";
import { TcgPanel } from "./TcgPanel";
import { TrpgPanel } from "./TrpgPanel";

type KitTab = "tcg" | "trpg" | "rpg";

const KIT_TABS: { id: KitTab; label: string }[] = [
  { id: "tcg", label: "TCG" },
  { id: "trpg", label: "TRPG" },
  { id: "rpg", label: "RPG" },
];

export function KitsPanel({
  project,
  root,
  onUpdate,
}: {
  project: Project;
  root: string;
  onUpdate: (mutate: (draft: Project) => void, key?: string) => void;
}) {
  const [tab, setTab] = useState<KitTab>("tcg");

  return (
    <div className="kits-view">
      <div className="kit-tabs" role="tablist" aria-label="장르 킷">
        {KIT_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`kit-tab${tab === item.id ? " active" : ""}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {tab === "tcg" && <TcgPanel project={project} root={root} onUpdate={onUpdate} />}
      {tab === "trpg" && <TrpgPanel project={project} onUpdate={onUpdate} />}
      {tab === "rpg" && <RpgPanel />}
    </div>
  );
}
