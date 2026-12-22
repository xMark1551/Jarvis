// Starts Jarvis (if it isn't running) and opens it in its own app window, with no tabs or address bar.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const PORT = process.env.PORT || 3000;
const URL = `http://localhost:${PORT}`;

const alive = () => fetch(URL, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false);

if (!(await alive())) {
  await import("./server.js");
  for (let i = 0; i < 40 && !(await alive()); i++) await new Promise((r) => setTimeout(r, 250));
}

const env = process.env;
const browsers = [
  path.join(env["ProgramFiles(x86)"] || "", "Microsoft/Edge/Application/msedge.exe"),
  path.join(env.ProgramFiles || "", "Microsoft/Edge/Application/msedge.exe"),
  path.join(env.ProgramFiles || "", "Google/Chrome/Application/chrome.exe"),
  path.join(env["ProgramFiles(x86)"] || "", "Google/Chrome/Application/chrome.exe"),
  path.join(env.LOCALAPPDATA || "", "Google/Chrome/Application/chrome.exe"),
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter((p) => p && existsSync(p));

if (browsers.length) {
  spawn(browsers[0], [`--app=${URL}`], { detached: true, stdio: "ignore" }).unref();
} else {
  console.log(`Couldn't find Edge or Chrome. Open ${URL} in your browser.`);
}
