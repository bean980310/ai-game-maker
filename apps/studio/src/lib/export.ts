import type { Project } from "@aigm/schema";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { fetchAssetPreview } from "./jobs";

const PLACEHOLDER = "__AIGM_PROJECT__";

/**
 * Fetches the prebuilt single-file player and embeds the project document.
 * `pnpm build:player` generates `public/player-template.html`.
 */
export async function buildExportHtml(project: Project, root: string): Promise<string> {
  const response = await fetch(`${import.meta.env.BASE_URL}player-template.html`, {
    cache: "no-cache",
  });
  if (!response.ok) {
    throw new Error(
      `플레이어 템플릿을 찾을 수 없습니다 (${response.status}). 먼저 pnpm build:player를 실행하세요.`,
    );
  }
  const template = await response.text();
  if (!template.includes(PLACEHOLDER)) {
    throw new Error("플레이어 템플릿에 __AIGM_PROJECT__ 자리표시자가 없습니다.");
  }

  const assets: Record<string, string> = {};
  if (isTauri() && root) {
    const supported = project.assets.filter(
      (asset) =>
        asset.kind === "image" ||
        asset.kind === "voice" ||
        asset.kind === "music" ||
        asset.kind === "sfx",
    );
    const entries = await Promise.all(
      supported.map(async (asset) => {
        const url = await fetchAssetPreview(root, asset.logicalPath).catch(() => null);
        return url ? ([asset.id, url] as const) : null;
      }),
    );
    for (const entry of entries) {
      if (entry) assets[entry[0]] = entry[1];
    }
  }

  // Escape '<' so project text can never terminate the JSON <script> tag.
  const payload = JSON.stringify({ project, assets }).replace(/</g, "\\u003c");
  return template.replace(PLACEHOLDER, () => payload);
}

export interface ExportResult {
  path: string | null;
  downloaded: boolean;
}

function slug(name: string): string {
  const value = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return value || "game";
}

function download(html: string, name: string): void {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${slug(name)}.html`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

export async function exportProject(html: string, name: string): Promise<ExportResult> {
  if (isTauri()) {
    const path = await invoke<string>("export_project", { html, name });
    return { path, downloaded: false };
  }
  download(html, name);
  return { path: null, downloaded: true };
}

export async function openExport(path: string): Promise<void> {
  await invoke("open_export", { path });
}
