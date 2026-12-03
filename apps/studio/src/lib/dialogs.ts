import { isTauri } from "@tauri-apps/api/core";
import { ask, message } from "@tauri-apps/plugin-dialog";

/** Confirmation that works in both the Tauri webview and browser mode. */
export async function confirmAction(text: string, title = "확인"): Promise<boolean> {
  if (isTauri()) {
    return ask(text, { title, kind: "warning" });
  }
  return window.confirm(text);
}

export async function showMessage(text: string, title = "AI Game Maker"): Promise<void> {
  if (isTauri()) {
    await message(text, { title, kind: "info" });
    return;
  }
  window.alert(text);
}
