import type { VnSave } from "@aigm/kit-vn";
import { invoke } from "@tauri-apps/api/core";

export interface CloudSaveSlot {
  id: string;
  name: string;
  savedAt: number;
  save: VnSave;
}

export function cloudListSaves(projectId: string): Promise<CloudSaveSlot[]> {
  return invoke<CloudSaveSlot[]>("vn_cloud_list", { projectId });
}

export function cloudPutSave(
  projectId: string,
  slotId: string,
  name: string,
  savedAt: number,
  save: VnSave,
): Promise<{ id: string; name: string; savedAt: number }> {
  return invoke("vn_cloud_put", { projectId, slotId, name, savedAt, save });
}

export function cloudDeleteSave(projectId: string, slotId: string): Promise<void> {
  return invoke<void>("vn_cloud_delete", { projectId, slotId });
}
