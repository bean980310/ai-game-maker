#!/usr/bin/env node
// Builds the static Tauri updater manifest (latest.json) from a macOS bundle.
//
// Usage:
//   node scripts/make-update-manifest.mjs \
//     --version 0.1.1 --tag v0.1.1 --repo owner/aigm \
//     --bundle apps/desktop/src-tauri/target/aarch64-apple-darwin/release/bundle \
//     [--notes "release notes"]
//
// The script renames the updater artifact to a URL-safe file name and writes
// latest.json next to the bundle output.

import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!key.startsWith("--")) continue;
    const name = key.slice(2);
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`missing value for ${key}`);
    }
    args[name] = value;
    index += 1;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
for (const required of ["version", "tag", "repo", "bundle"]) {
  if (!args[required]) {
    console.error(`missing --${required}`);
    process.exit(1);
  }
}

const bundleDir = args.bundle;
const macosDir = join(bundleDir, "macos");
if (!existsSync(macosDir)) {
  console.error(`no macOS bundle directory at ${macosDir}`);
  process.exit(1);
}

const artifact = readdirSync(macosDir).find((name) => name.endsWith(".app.tar.gz"));
if (!artifact) {
  console.error(`no .app.tar.gz in ${macosDir}`);
  process.exit(1);
}

const signaturePath = join(macosDir, `${artifact}.sig`);
if (!existsSync(signaturePath)) {
  console.error(`missing signature ${signaturePath}`);
  process.exit(1);
}

const safeArtifact = artifact.replace(/[^A-Za-z0-9._-]+/g, "-");
copyFileSync(join(macosDir, artifact), join(bundleDir, safeArtifact));
copyFileSync(signaturePath, join(bundleDir, `${safeArtifact}.sig`));

const url = `https://github.com/${args.repo}/releases/download/${args.tag}/${encodeURIComponent(safeArtifact)}`;
const signature = readFileSync(signaturePath, "utf8").trim();
const platform = { signature, url };

const manifest = {
  version: args.version,
  notes: args.notes ?? "",
  pub_date: new Date().toISOString(),
  platforms: {
    "darwin-aarch64-app": platform,
    "darwin-aarch64": platform,
  },
};

const output = join(bundleDir, "latest.json");
writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`wrote ${output}`);
console.log(`artifact ${safeArtifact}`);
