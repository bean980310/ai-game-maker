#!/usr/bin/env node
/**
 * Inlines the Vite player build into a single HTML file and publishes it as the
 * studio's export template. Run from `apps/player` after `vite build`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const dist = resolve("dist");
const indexPath = resolve(dist, "index.html");
if (!existsSync(indexPath)) {
  throw new Error(`missing player build at ${indexPath}`);
}

let html = readFileSync(indexPath, "utf8");

html = html.replace(
  /<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g,
  (_match, href) => {
    const file = resolve(dist, href.replace(/^\//, ""));
    if (!existsSync(file)) return "";
    return `<style>\n${readFileSync(file, "utf8")}\n</style>`;
  },
);

html = html.replace(
  /<script[^>]*type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g,
  (_match, src) => {
    const file = resolve(dist, src.replace(/^\//, ""));
    if (!existsSync(file)) {
      throw new Error(`missing player script ${file}`);
    }
    const js = readFileSync(file, "utf8").replace(/<\/script/gi, "<\\/script");
    return `<script type="module">\n${js}\n</script>`;
  },
);

// Any leftover external modulepreload/chunk reference means code splitting was
// not disabled and the single-file export would break.
if (/<script[^>]*src=|<link[^>]*href="[^"]+\.(js|css)"/.test(html)) {
  throw new Error("player build still references external assets; set inlineDynamicImports");
}

const placeholder = "__AIGM_PROJECT__";
if (!html.includes(placeholder)) {
  throw new Error("player template lost the __AIGM_PROJECT__ placeholder");
}

const out = resolve(dist, "player.html");
writeFileSync(out, html);

const studioPublic = resolve("../studio/public");
mkdirSync(studioPublic, { recursive: true });
const template = resolve(studioPublic, "player-template.html");
writeFileSync(template, html);

console.log(
  `player template: ${(html.length / 1024).toFixed(0)} kB -> ${template}`,
);
