import { getExtension } from "@aigm/extensions";
import type { Project } from "@aigm/schema";
import { useState } from "react";
import { RpgPanel } from "./RpgPanel";
import { TcgPanel } from "./TcgPanel";
import { TrpgPanel } from "./TrpgPanel";

const KIT_TABS = ["tcg", "trpg", "rpg"] as const;
type KitTab = (typeof KIT_TABS)[number];

function kitLabel(id: KitTab): string {
  return getExtension(id)?.name ?? id.toUpperCase();
}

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
        {KIT_TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`kit-tab${tab === id ? " active" : ""}`}
            onClick={() => setTab(id)}
          >
            {kitLabel(id)}
          </button>
        ))}
      </div>
      {tab === "tcg" && <TcgPanel project={project} root={root} onUpdate={onUpdate} />}
      {tab === "trpg" && <TrpgPanel project={project} onUpdate={onUpdate} />}
      {tab === "rpg" && <RpgPanel project={project} onUpdate={onUpdate} />}
    </div>
  );
}
