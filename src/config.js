// Shared settings: the port, and the one folder Jarvis is allowed to write in.
import path from "node:path";
import { mkdir } from "node:fs/promises";
import { cpSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const PORT = process.env.PORT || 3000;
export const WORKSPACE = path.resolve("jarvis-workspace");
await mkdir(WORKSPACE, { recursive: true });

// Copy the starter skills in on start-up. Files you already have are never overwritten.
try {
  cpSync(fileURLToPath(new URL("../starter-skills/", import.meta.url)), path.join(WORKSPACE, "skills"), {
    recursive: true,
    force: false,
  });
} catch {}

export function safe(rel = "") {
  const p = path.resolve(WORKSPACE, rel);
  if (p !== WORKSPACE && !p.startsWith(WORKSPACE + path.sep))
    throw new Error("That path is outside the Jarvis workspace.");
  return p;
}
