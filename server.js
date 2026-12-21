// Tiny proxy: keeps your API key on the server, serves the web page.
// This version talks to Google Gemini. index.html is unchanged: the server
// translates between the page's message format and Gemini's.
import http from "node:http";
import { readFile, mkdir, writeFile, readdir } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";

const PORT = process.env.PORT || 3000;
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const KEY = process.env.GEMINI_API_KEY;
const PROVIDER = (process.env.PROVIDER || "gemini").toLowerCase(); // 'gemini' or 'ollama'
const OLLAMA_URL = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "llama3.1";

const SYSTEM = () => `You are Jarvis, a concise, dry-witted personal assistant speaking aloud to your user.
Reply in one to three short spoken sentences. No markdown, lists or emoji.
Use tools when they help. If the user has turned on mouse control you can see and control their screen: call screenshot first, then use mouse_click, scroll, type_text and press_key. Give x and y in pixels of the latest screenshot. Work step by step and take a new screenshot after important actions to check the result. Never type passwords, make purchases, send messages or delete things unless the user clearly asked. If unsure, stop and ask. Current date and time: ${new Date().toString()}.`;

const send = (res, code, body, type = "application/json") => {
  res.writeHead(code, { "Content-Type": type });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
};

// page format -> Gemini format
function toGeminiContents(messages) {
  const nameById = {};
  const contents = [];
  for (const m of messages) {
    const blocks = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;
    const parts = [],
      imgs = [];
    for (const b of blocks) {
      if (b.type === "text") parts.push({ text: b.text });
      else if (b.type === "tool_use") {
        nameById[b.id] = b.name;
        const p = { functionCall: { name: b.name, args: b.input || {} } };
        if (b.sig) p.thoughtSignature = b.sig; // some Gemini models require this echoed back
        parts.push(p);
      } else if (b.type === "tool_result") {
        parts.push({ functionResponse: { name: nameById[b.tool_use_id], response: { result: b.content } } });
        if (b.image) imgs.push({ inlineData: { mimeType: b.image.mime, data: b.image.data } });
      }
    }
    if (imgs.length) parts.push({ text: "Here is the latest screenshot." }, ...imgs);
    contents.push({ role: m.role === "assistant" ? "model" : "user", parts });
  }
  return contents;
}

const toGeminiTools = (tools) => [
  {
    functionDeclarations: tools.map((t) => {
      const d = { name: t.name, description: t.description };
      if (Object.keys(t.input_schema?.properties || {}).length) d.parameters = t.input_schema;
      return d;
    }),
  },
];

// Gemini response -> page format
function toPageContent(data) {
  const parts = data.candidates?.[0]?.content?.parts || [];
  const content = [];
  let n = 0;
  for (const p of parts) {
    if (p.text) content.push({ type: "text", text: p.text });
    if (p.functionCall)
      content.push({
        type: "tool_use",
        id: "call_" + Date.now() + "_" + n++,
        name: p.functionCall.name,
        input: p.functionCall.args || {},
        sig: p.thoughtSignature,
      });
  }
  return content.length ? content : [{ type: "text", text: "Sorry, I have nothing to say to that." }];
}

// ---------- Local actions (everything is locked inside ./jarvis-workspace) ----------
const WORKSPACE = path.resolve("jarvis-workspace");
await mkdir(WORKSPACE, { recursive: true });

function safe(rel = "") {
  const p = path.resolve(WORKSPACE, rel);
  if (p !== WORKSPACE && !p.startsWith(WORKSPACE + path.sep))
    throw new Error("That path is outside the Jarvis workspace.");
  return p;
}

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

// ---------- Ollama (local model) ----------
function toOllamaMessages(messages) {
  const out = [{ role: "system", content: SYSTEM() }];
  const nameById = {};
  for (const m of messages) {
    const blocks = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;
    const text = blocks
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join(" ");
    if (m.role === "assistant") {
      const calls = blocks.filter((b) => b.type === "tool_use");
      calls.forEach((b) => {
        nameById[b.id] = b.name;
      });
      const msg = { role: "assistant", content: text };
      if (calls.length) msg.tool_calls = calls.map((b) => ({ function: { name: b.name, arguments: b.input || {} } }));
      out.push(msg);
    } else {
      const imgs = [];
      for (const b of blocks) {
        if (b.type !== "tool_result") continue;
        out.push({ role: "tool", tool_name: nameById[b.tool_use_id], content: String(b.content) });
        if (b.image) imgs.push(b.image.data);
      }
      if (text) out.push({ role: "user", content: text });
      if (imgs.length) out.push({ role: "user", content: "Here is the latest screenshot.", images: imgs });
    }
  }
  return out;
}

async function chatOllama(messages, tools) {
  let r;
  try {
    r = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        stream: false,
        messages: toOllamaMessages(messages),
        tools: tools.map((t) => ({
          type: "function",
          function: { name: t.name, description: t.description, parameters: t.input_schema },
        })),
      }),
      signal: AbortSignal.timeout(180000),
    });
  } catch {
    return [
      502,
      { error: `Can't reach Ollama at ${OLLAMA_URL}. Is it running? Then run: ollama pull ${OLLAMA_MODEL}` },
    ];
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) return [r.status, { error: data.error || "Ollama error " + r.status }];
  const msg = data.message || {};
  const content = [];
  if (msg.content && msg.content.trim()) content.push({ type: "text", text: msg.content.trim() });
  (msg.tool_calls || []).forEach((c, i) => {
    let input = c.function?.arguments || {};
    if (typeof input === "string") {
      try {
        input = JSON.parse(input);
      } catch {
        input = {};
      }
    }
    content.push({ type: "tool_use", id: "call_" + Date.now() + "_" + i, name: c.function.name, input });
  });
  return [
    200,
    { content: content.length ? content : [{ type: "text", text: "Sorry, I have nothing to say to that." }] },
  ];
}

// ---------- Mouse & keyboard control (Windows, off until the user switches it on) ----------
let mouseOn = false,
  mouseChild = null,
  shot = null;

const PS_HEAD = String.raw`$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class W {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, int d, int e);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
}
"@
[void][W]::SetProcessDPIAware()
function Pos { $p = New-Object W+POINT; [void][W]::GetCursorPos([ref]$p); return $p }
function Guard($ex, $ey) {
  $p = Pos
  if ($p.X -le 1 -and $p.Y -le 1) { Write-Output 'Stopped: the mouse is in the top-left corner.'; exit 9 }
  if ($ex -ne $null -and ([Math]::Abs($p.X - $ex) -gt 60 -or [Math]::Abs($p.Y - $ey) -gt 60)) { Write-Output 'Stopped: you moved the mouse.'; exit 9 }
}
function Glide($tx, $ty) {
  $p = Pos; $sx = $p.X; $sy = $p.Y
  $d = [Math]::Sqrt(($tx-$sx)*($tx-$sx) + ($ty-$sy)*($ty-$sy))
  $n = [Math]::Max(15, [Math]::Min(70, [int]($d / 12)))
  $ex = $sx; $ey = $sy
  for ($i = 1; $i -le $n; $i++) {
    Guard $ex $ey
    $t = $i / $n; $e = $t*$t*(3 - 2*$t)
    $ex = [int]($sx + ($tx-$sx)*$e); $ey = [int]($sy + ($ty-$sy)*$e)
    [void][W]::SetCursorPos($ex, $ey)
    Start-Sleep -Milliseconds 14
  }
}
function Click($btn) {
  if ($btn -eq 'right') { [W]::mouse_event(8,0,0,0,0); [W]::mouse_event(16,0,0,0,0) }
  else { [W]::mouse_event(2,0,0,0,0); [W]::mouse_event(4,0,0,0,0) }
}
`;

const KEYS = {
  enter: "{ENTER}",
  tab: "{TAB}",
  escape: "{ESC}",
  backspace: "{BACKSPACE}",
  delete: "{DELETE}",
  up: "{UP}",
  down: "{DOWN}",
  left: "{LEFT}",
  right: "{RIGHT}",
  home: "{HOME}",
  end: "{END}",
  pageup: "{PGUP}",
  pagedown: "{PGDN}",
  space: " ",
  f5: "{F5}",
  "ctrl+a": "^a",
  "ctrl+c": "^c",
  "ctrl+v": "^v",
  "ctrl+x": "^x",
  "ctrl+z": "^z",
  "ctrl+y": "^y",
  "ctrl+f": "^f",
  "ctrl+s": "^s",
  "ctrl+l": "^l",
  "ctrl+t": "^t",
};

function runPS(body, env = {}) {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(PS_HEAD + body, "utf16le").toString("base64");
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
      env: { ...process.env, ...env },
      windowsHide: true,
    });
    mouseChild = child;
    let out = "",
      err = "";
    const timer = setTimeout(() => child.kill(), 30000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (mouseChild === child) mouseChild = null;
      if (code === 0) return resolve(out.trim());
      if (code === 9) mouseOn = false; // user took over or hit the corner: switch control off
      reject(
        new Error(
          out.trim() ||
            (err.includes("CLIXML") || !err.trim() ? "The mouse helper failed or was stopped." : err.trim()),
        ),
      );
    });
  });
}

function toReal(x, y) {
  if (!shot) throw new Error("Take a screenshot first.");
  const px = Number(x),
    py = Number(y);
  if (!Number.isFinite(px) || !Number.isFinite(py)) throw new Error("x and y must be numbers.");
  const k = shot.w / shot.nw;
  return [Math.min(Math.max(Math.round(px * k), 5), shot.w - 5), Math.min(Math.max(Math.round(py * k), 5), shot.h - 5)];
}

async function mouseAction(a) {
  if (a.action === "enable") {
    if (a.on && process.platform !== "win32") throw new Error("Mouse control is only built for Windows.");
    mouseOn = !!a.on;
    if (!mouseOn && mouseChild) mouseChild.kill();
    return mouseOn ? "Mouse control is on." : "Mouse control is off.";
  }
  if (a.action === "stop") {
    mouseOn = false;
    if (mouseChild) mouseChild.kill();
    return "Stopped.";
  }
  if (process.platform !== "win32") throw new Error("Mouse control is only built for Windows.");
  if (!mouseOn) throw new Error("Mouse control is off. Tick 'Let Jarvis control my mouse' on the page first.");

  if (a.action === "screenshot") {
    const out = await runPS(String.raw`$w = [W]::GetSystemMetrics(0); $h = [W]::GetSystemMetrics(1)
$bmp = New-Object System.Drawing.Bitmap $w, $h
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen(0, 0, 0, 0, $bmp.Size)
$s = [Math]::Min(1.0, 1280.0 / $w); $nw = [int]($w * $s); $nh = [int]($h * $s)
$small = New-Object System.Drawing.Bitmap $bmp, $nw, $nh
$ms = New-Object System.IO.MemoryStream
$small.Save($ms, [System.Drawing.Imaging.ImageFormat]::Jpeg)
Write-Output ("$w $h $nw $nh " + [Convert]::ToBase64String($ms.ToArray()))`);
    const [w, h, nw, nh, data] = out.split(" ");
    shot = { w: +w, h: +h, nw: +nw, nh: +nh };
    return {
      result: `Screenshot taken, ${nw} by ${nh} pixels. Give x and y in this image's pixels.`,
      image: { mime: "image/jpeg", data },
    };
  }
  if (a.action === "move" || a.action === "click") {
    const [x, y] = toReal(a.x, a.y);
    const btn = a.button === "right" ? "right" : "left";
    let body = `Glide ${x} ${y}\n`;
    if (a.action === "click") {
      body += `Start-Sleep -Milliseconds 250\nClick '${btn}'\n`;
      if (a.double) body += `Start-Sleep -Milliseconds 90\nClick '${btn}'\n`;
    }
    await runPS(body + "Write-Output 'ok'");
    return a.action === "move"
      ? "Moved the mouse."
      : `${a.double ? "Double-clicked" : btn === "right" ? "Right-clicked" : "Clicked"} at the spot.`;
  }
  if (a.action === "scroll") {
    const delta = Math.max(-1200, Math.min(1200, Math.round(-120 * Number(a.amount || 0))));
    await runPS(`Guard $null $null\n[W]::mouse_event(2048, 0, 0, ${delta}, 0)\nWrite-Output 'ok'`);
    return "Scrolled.";
  }
  if (a.action === "type") {
    const text = String(a.text ?? "").slice(0, 300);
    await runPS(
      String.raw`$t = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:JT))
foreach ($c in $t.ToCharArray()) {
  Guard $null $null
  $s = [string]$c
  if ($s -eq [string][char]13) { continue }
  if ($s -eq [string][char]10) { $s = '{ENTER}' } elseif ('+^%~(){}[]'.Contains($s)) { $s = '{' + $s + '}' }
  [System.Windows.Forms.SendKeys]::SendWait($s)
  Start-Sleep -Milliseconds 30
}
Write-Output 'ok'`,
      { JT: Buffer.from(text, "utf8").toString("base64") },
    );
    return "Typed the text.";
  }
  if (a.action === "key") {
    const k = KEYS[String(a.key).toLowerCase()];
    if (!k) throw new Error("Allowed keys: " + Object.keys(KEYS).join(", "));
    await runPS(`Guard $null $null\n[System.Windows.Forms.SendKeys]::SendWait('${k}')\nWrite-Output 'ok'`);
    return `Pressed ${a.key}.`;
  }
  throw new Error("Unknown mouse action.");
}

// ---------- Blender launcher ----------
async function bridgeUp() {
  try {
    const r = await fetch("http://127.0.0.1:9876", {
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
    return null;
  }
  if (process.platform === "darwin") return "/Applications/Blender.app/Contents/MacOS/Blender";
  return "blender";
}

async function openBlender() {
  if (await bridgeUp()) return "Blender is already open and ready.";
  const exe = await findBlender();
  if (!exe) throw new Error("I could not find Blender. Set BLENDER_PATH in .env to your blender.exe.");
  const bridge = path.resolve("blender_jarvis_bridge.py");
  const child = spawn(exe, ["--python", bridge], { detached: true, stdio: "ignore" });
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

async function localAction({ action, path: rel, content, app }) {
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
  if (action === "list_files") {
    const items = await readdir(safe(rel || ""), { withFileTypes: true });
    return items.map((i) => (i.isDirectory() ? "[folder] " : "") + i.name).join("\n") || "Empty.";
  }
  if (action === "open_app") {
    if (app === "blender") return await openBlender();
    const entry = (APPS[process.platform] || {})[app];
    if (!entry) throw new Error(`I can't open "${app}" on this computer.`);
    const child = spawn(entry[0], entry[1], { detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
    return `Opened ${app}.`;
  }
  throw new Error("Unknown action.");
}

http
  .createServer(async (req, res) => {
    // Block other websites from sending commands to this local server.
    const origin = req.headers.origin;
    if (origin && origin !== `http://localhost:${PORT}` && origin !== `http://127.0.0.1:${PORT}`)
      return send(res, 403, { error: "forbidden origin" });
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
      return send(res, 200, await readFile("public/index.html", "utf8"), "text/html; charset=utf-8");
    }
    if (req.method === "POST" && req.url === "/api/local") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      try {
        return send(res, 200, { result: await localAction(JSON.parse(raw)) });
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }
    if (req.method === "POST" && req.url === "/api/mouse") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      try {
        const out = await mouseAction(JSON.parse(raw));
        return send(res, 200, typeof out === "string" ? { result: out } : out);
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }
    if (req.method === "POST" && req.url === "/api/blender") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      try {
        const r = await fetch("http://127.0.0.1:9876", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: raw,
          signal: AbortSignal.timeout(130000),
        });
        return send(res, r.status, await r.text());
      } catch {
        return send(res, 502, { error: "Can't reach Blender. Open Blender and run blender_jarvis_bridge.py first." });
      }
    }
    if (req.method === "POST" && req.url === "/api/chat") {
      if (PROVIDER === "gemini" && !KEY) return send(res, 500, { error: "GEMINI_API_KEY is not set in .env" });
      let raw = "";
      for await (const chunk of req) raw += chunk;
      try {
        const { messages, tools } = JSON.parse(raw);
        if (PROVIDER === "ollama") {
          const [code, body] = await chatOllama(messages, tools);
          return send(res, code, body);
        }
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": KEY },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: SYSTEM() }] },
            contents: toGeminiContents(messages),
            tools: toGeminiTools(tools),
          }),
        });
        const data = await r.json();
        if (!r.ok) return send(res, r.status, { error: data.error?.message || "Gemini error " + r.status });
        return send(res, 200, { content: toPageContent(data) });
      } catch (e) {
        return send(res, 500, { error: String(e) });
      }
    }
    send(res, 404, { error: "not found" });
  })
  .listen(PORT, "127.0.0.1", () =>
    console.log(
      `Jarvis running at http://localhost:${PORT} (${PROVIDER === "ollama" ? "Ollama: " + OLLAMA_MODEL : "Gemini: " + MODEL})`,
    ),
  );
