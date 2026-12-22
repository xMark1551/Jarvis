import { $, add, orb } from "./dom.js";

/* ---------- Model picker ---------- */
let cfg,
  models = [],
  listSeq = 0,
  pulling = false;
export const msg = (t) => ($("mmsg").textContent = t);
export async function api(url, body) {
  const r = await fetch(
    url,
    body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
  );
  const d = await r.json();
  if (d.error) throw new Error(d.error);
  return d;
}
const shown = () => $("prov").value;
function renderSettings() {
  const p = cfg.providers.find((x) => x.id === shown());
  const active = cfg.providers.find((x) => x.id === cfg.provider);
  $("msum").textContent = `Model: ${cfg.model || "none chosen"} · ${active.label}`;
  $("keyrow").hidden = !p.needsKey;
  $("key").placeholder = p.hasKey ? "Key saved. Paste to replace" : "Paste your API key";
  $("keyclear").hidden = !p.hasKey;
  $("baserow").hidden = p.id !== "custom";
  $("base").value = cfg.customBase;
  $("mpull").hidden = p.id !== "ollama";
}
function renderList() {
  const q = $("mfind").value.trim().toLowerCase();
  $("mlist").replaceChildren(
    ...models
      .filter((m) => m.name.toLowerCase().includes(q))
      .map((m) => {
        const row = document.createElement("div");
        row.className = "m";
        const name = document.createElement("span");
        name.textContent = m.name;
        row.append(name);
        const tags = [];
        if (m.downloaded) tags.push("Downloaded" + (m.size ? ` · ${(m.size / 1e9).toFixed(1)} GB` : ""));
        if (cfg.provider === shown() && cfg.model === m.name) tags.push("In use");
        for (const t of tags) {
          const s = document.createElement("span");
          s.className = "tag";
          s.textContent = t;
          row.append(s);
        }
        const b = document.createElement("button");
        b.type = "button";
        const pull = m.downloaded === false;
        b.textContent = pull ? "Pull" : "Use";
        b.disabled = pull && pulling;
        b.onclick = () => (pull ? pullModel(m.name) : useModel(m.name));
        row.append(b);
        return row;
      }),
  );
}
async function loadModels() {
  const seq = ++listSeq,
    id = shown();
  models = [];
  renderList();
  msg("Loading models…");
  try {
    const d = await api("/api/models?provider=" + id);
    if (seq !== listSeq) return; // the user already switched provider
    models = d.models;
    msg(models.length ? "" : "No models found.");
    renderList();
  } catch (e) {
    if (seq === listSeq) msg(e.message);
  }
}
async function save(body) {
  try {
    const before = cfg.provider + cfg.model;
    cfg = await api("/api/settings", { provider: shown(), ...body });
    // Tool-call history is provider-specific, so a new model starts a new conversation.
    if (before !== cfg.provider + cfg.model) {
      history = [];
      add("sys", `Now using ${cfg.model || "no model yet"}. New conversation.`);
    }
    renderSettings();
    renderList();
    return true;
  } catch (e) {
    msg(e.message);
    return false;
  }
}
const busy = () => orb.dataset.s === "thinking";
const useModel = (model) => (busy() ? msg("Wait for Jarvis to finish first.") : save({ model }));
async function pullModel(model) {
  if (pulling) return msg("A download is already running.");
  pulling = true;
  renderList();
  msg(`Downloading ${model}…`);
  try {
    const r = await fetch("/api/pull", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model }),
    });
    if (!r.ok) throw new Error((await r.json()).error);
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "",
      ok = false;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (buf += value).split("\n");
      buf = lines.pop();
      for (const line of lines.filter(Boolean)) {
        const d = JSON.parse(line);
        if (d.error) throw new Error(d.error);
        ok ||= d.status === "success";
        const pct = d.total ? ` ${Math.floor(((d.completed || 0) / d.total) * 100)}%` : "";
        msg(`${model}: ${d.status}${pct}`);
      }
    }
    if (!ok) throw new Error("The download stopped before finishing. Pull again to resume.");
    pulling = false;
    if (shown() === "ollama") await loadModels();
    msg(`${model} downloaded. Press Use to switch to it.`);
  } catch (e) {
    pulling = false;
    renderList();
    msg(e.message);
  }
}
$("prov").onchange = () => {
  $("key").value = $("mfind").value = "";
  renderSettings();
  loadModels();
};
$("keyrow").onsubmit = async (e) => {
  e.preventDefault();
  const key = $("key").value.trim();
  const model = cfg.models[shown()];
  if (key && (await save({ key, model }))) {
    $("key").value = "";
    loadModels();
  }
};
$("keyclear").onclick = async () => {
  if (await save({ clearKey: true })) loadModels();
};
$("basesave").onclick = async () => {
  if (await save({ customBase: $("base").value })) loadModels();
};
$("mfind").oninput = renderList;
$("muse").onclick = () => $("mfind").value.trim() && useModel($("mfind").value.trim());
$("mpull").onclick = () => $("mfind").value.trim() && pullModel($("mfind").value.trim());
api("/api/settings").then((d) => {
  cfg = d;
  $("prov").replaceChildren(...d.providers.map((p) => new Option(p.label, p.id)));
  $("prov").value = d.provider;
  renderSettings();
  loadModels();
});
