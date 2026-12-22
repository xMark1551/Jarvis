// Decides what to do with each request: block outsiders, run an API call or serve a file.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PORT } from "./config.js";
import { send, readBody } from "./http.js";
import { SYSTEM } from "./prompt.js";
import { chat, publicSettings, saveSettings, listModels, pullModel } from "./providers.js";
import { localAction } from "./actions/local.js";
import { mouseAction } from "./actions/mouse/index.js";
import { sendToBlender } from "./actions/blender.js";

const PUBLIC_DIR = fileURLToPath(new URL("../public/", import.meta.url));
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

// Each route gets the parsed JSON body, the response and the URL.
// Return a value to send it as JSON, or return nothing if the route replied itself.
const routes = {
  "GET /api/settings": () => publicSettings(),
  "GET /api/models": async (_b, _res, url) => ({ models: await listModels(url.searchParams.get("provider")) }),
  "POST /api/settings": (body) => saveSettings(body),
  "POST /api/pull": async (body, res) => void (await pullModel(body.model, res)),
  "POST /api/chat": async (body) => ({ content: await chat(SYSTEM(), body.messages, body.tools) }),
  "POST /api/local": async (body) => ({ result: await localAction(body) }),
  "POST /api/mouse": async (body) => {
    const out = await mouseAction(body);
    return typeof out === "string" ? { result: out } : out;
  },
  "POST /api/blender": async (body, res) => {
    const r = await sendToBlender(body);
    send(res, r.status, r.text);
  },
};

async function serveFile(res, urlPath) {
  const rel = urlPath === "/" ? "index.html" : decodeURIComponent(urlPath).replace(/^\/+/, "");
  const file = path.resolve(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 404, { error: "not found" });
  try {
    send(res, 200, await readFile(file), TYPES[path.extname(file)] || "application/octet-stream");
  } catch {
    send(res, 404, { error: "not found" });
  }
}

export async function handler(req, res) {
  // Block other websites from sending commands to this local server.
  const ok = [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`];
  if (!ok.includes(`http://${req.headers.host}`)) return send(res, 403, { error: "forbidden host" });
  if (req.headers.origin && !ok.includes(req.headers.origin)) return send(res, 403, { error: "forbidden origin" });

  const url = new URL(req.url, "http://localhost");
  const route = routes[`${req.method} ${url.pathname}`];
  if (route) {
    try {
      const body = req.method === "POST" ? JSON.parse(await readBody(req)) : {};
      const out = await route(body, res, url);
      if (out !== undefined) send(res, 200, out);
    } catch (e) {
      if (!res.headersSent) send(res, e.status || 400, { error: e.message });
    }
    return;
  }
  if (req.method === "GET" && !url.pathname.startsWith("/api/")) return serveFile(res, url.pathname);
  send(res, 404, { error: "not found" });
}
