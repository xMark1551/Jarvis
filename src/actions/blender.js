// Starts Blender with the Jarvis bridge loaded, and passes commands to it.
import path from "node:path";
import { readdir } from "node:fs/promises";
import { spawn, execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

const BRIDGE_URL = "http://127.0.0.1:9876";
// Secret shared with the Blender we start. Only then can approved code run in Blender.
const TOKEN = randomBytes(16).toString("hex");

// Sends a command to the bridge running inside Blender.
export async function sendToBlender(body) {
  try {
    const r = await fetch(BRIDGE_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-jarvis-token": TOKEN },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(130000),
    });
    return { status: r.status, text: await r.text() };
  } catch {
    return { status: 502, text: JSON.stringify({ error: "Can't reach Blender. Say \"open Blender\" first." }) };
  }
}

async function bridgeUp() {
  try {
    const r = await fetch(BRIDGE_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"command":"list"}',
      signal: AbortSignal.timeout(1500),
    });
    return r.status < 500;
  } catch {
    return false;
  }
}

// Finds blender.exe from Start menu or desktop shortcuts, or the .blend file association.
const FIND_BLENDER = `
$sh = New-Object -ComObject WScript.Shell
$dirs = 'Programs','CommonPrograms','Desktop','CommonDesktopDirectory' | ForEach-Object { [Environment]::GetFolderPath($_) }
$found = @(Get-ChildItem $dirs -Recurse -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object { $sh.CreateShortcut($_.FullName).TargetPath })
$cmd = (Get-ItemProperty 'Registry::HKEY_CLASSES_ROOT\\blendfile\\shell\\open\\command' -ErrorAction SilentlyContinue).'(default)'
if ($cmd -match '^"([^"]+)"') { $found += $matches[1] }
$found | Where-Object { $_ -match 'blender(-launcher)?\\.exe$' -and (Test-Path $_) } | ForEach-Object { $_ -replace 'blender-launcher\\.exe$','blender.exe' } | Select-Object -First 1
`;
const searchBlender = () => new Promise((resolve) => {
  execFile("powershell.exe", ["-NoProfile", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8\n" + FIND_BLENDER],
    { windowsHide: true, timeout: 20000 }, (err, out) => resolve(err ? null : out.trim() || null));
});

async function findBlender() {
  if (process.env.BLENDER_PATH) return process.env.BLENDER_PATH;
  if (process.platform === "win32") {
    const base = "C:\\Program Files\\Blender Foundation";
    try {
      const dirs = (await readdir(base))
        .filter((d) => d.startsWith("Blender"))
        .sort()
        .reverse(); // newest version first
      if (dirs.length) return path.join(base, dirs[0], "blender.exe");
    } catch {}
    return await searchBlender();
  }
  if (process.platform === "darwin") return "/Applications/Blender.app/Contents/MacOS/Blender";
  return "blender";
}

export async function openBlender() {
  if (await bridgeUp()) return "Blender is already open and ready.";
  const exe = await findBlender();
  if (!exe) throw new Error("I could not find Blender. Set BLENDER_PATH in .env to your blender.exe.");
  const bridge = fileURLToPath(new URL("../../blender/blender_jarvis_bridge.py", import.meta.url));
  const child = spawn(exe, ["--python", bridge], { detached: true, stdio: "ignore", env: { ...process.env, JARVIS_BRIDGE_TOKEN: TOKEN } });
  let failed = false;
  child.on("error", () => {
    failed = true;
  });
  child.unref();
  for (let i = 0; i < 45; i++) {
    // wait up to ~45 seconds for Blender to start
    await new Promise((r) => setTimeout(r, 1000));
    if (failed) throw new Error("Blender would not start. Check BLENDER_PATH in .env.");
    if (await bridgeUp()) return "Blender is open and ready.";
  }
  return "Blender is still starting. Give it a few more seconds.";
}
