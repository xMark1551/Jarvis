// Opens apps: a short allowlist first, then anything in the Windows Start menu.
import { spawn, execFile } from "node:child_process";
import { WORKSPACE } from "../config.js";
import { openBlender } from "./blender.js";

// Fixed allowlist: Jarvis can only start these, never arbitrary commands.
const APPS = {
  win32: {
    notepad: ["notepad.exe", []],
    calculator: ["calc.exe", []],
    paint: ["mspaint.exe", []],
    files: ["explorer.exe", [WORKSPACE]],
  },
  darwin: {
    notepad: ["open", ["-a", "TextEdit"]],
    calculator: ["open", ["-a", "Calculator"]],
    files: ["open", [WORKSPACE]],
  },
  linux: { notepad: ["gedit", []], calculator: ["gnome-calculator", []], files: ["xdg-open", [WORKSPACE]] },
};

// Looks apps up in the Windows Start menu, so no paths are needed.
const startApps = () => new Promise((resolve, reject) => {
  execFile("powershell.exe",
    ["-NoProfile", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; ConvertTo-Json @(Get-StartApps)"],
    { windowsHide: true, timeout: 20000 },
    (err, out) => {
      try { if (err) throw err; resolve(JSON.parse(out)); } catch (e) { reject(e); }
    });
});

async function openInstalled(name) {
  const want = String(name ?? "").trim().toLowerCase();
  if (!want) throw new Error("Which app?");
  const apps = (await startApps()).filter((a) => !/powershell|command prompt|terminal|uninstall|registry/i.test(a.Name));
  const hit = apps.find((a) => a.Name.toLowerCase() === want) || apps.find((a) => a.Name.toLowerCase().includes(want));
  if (!hit) throw new Error(`I couldn't find an app called ${name}.`);
  spawn("explorer.exe", [`shell:AppsFolder\\${hit.AppID}`], { detached: true, stdio: "ignore" }).unref();
  return `Opened ${hit.Name}.`;
}

export async function openApp(app) {
  if (app === "blender") return await openBlender();
  const entry = (APPS[process.platform] || {})[app];
  if (!entry && process.platform === "win32") return await openInstalled(app);
  if (!entry) throw new Error(`I can't open "${app}" on this computer.`);
  const child = spawn(entry[0], entry[1], { detached: true, stdio: "ignore" });
  child.on("error", () => {});
  child.unref();
  return `Opened ${app}.`;
}
