// Actions on files inside the Jarvis workspace, plus saved lessons and opening apps.
import path from "node:path";
import { readFile, mkdir, writeFile, readdir, appendFile } from "node:fs/promises";
import { safe } from "../config.js";
import { openApp } from "./apps.js";

export async function localAction({ action, path: rel, content, app }) {
  if (action === "create_folder") {
    await mkdir(safe(rel), { recursive: true });
    return `Folder created: ${rel}`;
  }
  if (action === "write_file") {
    if (String(content ?? "").length > 100_000) throw new Error("File too large.");
    const p = safe(rel);
    await mkdir(path.dirname(p), { recursive: true });
    try {
      await writeFile(p, String(content ?? ""), { flag: "wx" });
    } catch (e) {
      // wx = never overwrite
      if (e.code === "EEXIST") throw new Error("A file with that name already exists.");
      throw e;
    }
    return `File created: ${rel}`;
  }
  if (action === "read_file") return (await readFile(safe(rel), "utf8")).slice(0, 20000);
  if (action === "remember") {
    const lesson = String(content ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (!lesson) throw new Error("Nothing to remember.");
    await appendFile(safe("memory.md"), `- ${lesson}\n`);
    return "Remembered.";
  }
  if (action === "list_files") {
    const items = await readdir(safe(rel || ""), { withFileTypes: true });
    return items.map((i) => (i.isDirectory() ? "[folder] " : "") + i.name).join("\n") || "Empty.";
  }
  if (action === "open_app") return await openApp(app);
  throw new Error("Unknown action.");
}
