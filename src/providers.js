// Model providers: local Ollama plus cloud APIs. API keys stay on the server.
import { readFile, writeFile } from "node:fs/promises";

const OLLAMA_URL = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
// Kept next to the server, outside jarvis-workspace, so Jarvis's file tools can't reach it.
const SETTINGS_FILE = "jarvis-settings.json";

export const PROVIDERS = {
  ollama: { label: "Local (Ollama)", kind: "ollama" },
  gemini: { label: "Google Gemini", kind: "gemini", env: "GEMINI_API_KEY", base: "https://generativelanguage.googleapis.com/v1beta" },
  openai: { label: "OpenAI", kind: "openai", env: "OPENAI_API_KEY", base: "https://api.openai.com/v1" },
  anthropic: { label: "Anthropic Claude", kind: "anthropic", env: "ANTHROPIC_API_KEY", base: "https://api.anthropic.com/v1" },
  openrouter: { label: "OpenRouter", kind: "openai", env: "OPENROUTER_API_KEY", base: "https://openrouter.ai/api/v1" },
  groq: { label: "Groq", kind: "openai", env: "GROQ_API_KEY", base: "https://api.groq.com/openai/v1" },
  deepseek: { label: "DeepSeek", kind: "openai", env: "DEEPSEEK_API_KEY", base: "https://api.deepseek.com/v1" },
  mistral: { label: "Mistral", kind: "openai", env: "MISTRAL_API_KEY", base: "https://api.mistral.ai/v1" },
  xai: { label: "xAI Grok", kind: "openai", env: "XAI_API_KEY", base: "https://api.x.ai/v1" },
  together: { label: "Together AI", kind: "openai", env: "TOGETHER_API_KEY", base: "https://api.together.xyz/v1" },
  custom: { label: "Other (OpenAI-compatible)", kind: "openai", env: "CUSTOM_API_KEY" },
};

// Suggestions shown with a Pull button when not downloaded yet. Any other name can be typed in.
const SUGGESTED = ["llama3.2", "llama3.1", "qwen3", "mistral", "gemma3", "phi4-mini", "deepseek-r1", "qwen2.5vl", "llava"];

// ---------- Settings ----------
const first = (process.env.PROVIDER || "gemini").toLowerCase();
const envModel = { gemini: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", ollama: process.env.OLLAMA_MODEL || "llama3.1" };
let settings = { provider: PROVIDERS[first] ? first : "gemini", models: { ...envModel }, keys: {}, customBase: process.env.CUSTOM_BASE_URL || "" };
try {
  settings = { ...settings, ...JSON.parse(await readFile(SETTINGS_FILE, "utf8")) };
} catch (e) {
  if (e.code !== "ENOENT") console.warn(`Ignoring unreadable ${SETTINGS_FILE}: ${e.message}`);
}

const keyFor = (id) => settings.keys[id] || process.env[PROVIDERS[id].env] || "";
const baseFor = (id) => (id === "custom" ? settings.customBase : PROVIDERS[id].base);

export const current = () => ({ provider: settings.provider, model: settings.models[settings.provider] || "" });

export const publicSettings = () => ({
  ...current(),
  models: settings.models,
  customBase: settings.customBase,
  providers: Object.entries(PROVIDERS).map(([id, p]) => ({
    id,
    label: p.label,
    needsKey: p.kind !== "ollama",
    hasKey: p.kind !== "ollama" && !!keyFor(id),
  })),
});

export async function saveSettings({ provider, model, key, clearKey, customBase }) {
  if (!Object.hasOwn(PROVIDERS, provider)) throw new Error("Unknown provider.");
  if (provider === "custom" && customBase !== undefined) {
    const url = String(customBase).trim().replace(/\/+$/, "");
    if (url && !/^https?:\/\//.test(url)) throw new Error("Base URL must start with http:// or https://");
    // Never send a saved key to a different server.
    if (url !== settings.customBase) delete settings.keys.custom;
    settings.customBase = url;
  }
  if (clearKey) delete settings.keys[provider];
  if (key) settings.keys[provider] = String(key).trim();
  if (model) settings.models[provider] = String(model).trim();
  settings.provider = provider;
  await writeFile(SETTINGS_FILE, JSON.stringify(settings, null, 2), { mode: 0o600 });
  return publicSettings();
}

// ---------- HTTP ----------
function authHeaders(id) {
  const key = keyFor(id);
  const kind = PROVIDERS[id].kind;
  if (kind === "gemini") return { "x-goog-api-key": key };
  if (kind === "anthropic") return { "x-api-key": key, "anthropic-version": "2023-06-01" };
  return key ? { authorization: `Bearer ${key}` } : {}; // some custom servers need no key
}

function checkReady(id) {
  if (id === "custom" && !settings.customBase) throw new Error("Enter the base URL for your provider first.");
  if (id !== "custom" && !keyFor(id)) throw new Error(`Add an API key for ${PROVIDERS[id].label} first.`);
}

async function call(url, { body, headers = {}, name }) {
  let r;
  try {
    r = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(180000),
    });
  } catch {
    throw new Error(name === "Ollama" ? `Can't reach Ollama at ${OLLAMA_URL}. Is it installed and running?` : `Can't reach ${name}.`);
  }
  const data = await r.json().catch(() => null);
  if (!r.ok || !data) {
    const msg = data?.error?.message || data?.error || data?.message || `${name} error ${r.status}`;
    throw Object.assign(new Error(typeof msg === "string" ? msg : JSON.stringify(msg)), { status: r.ok ? 502 : r.status });
  }
  return data;
}

// ---------- Model lists ----------
const withTag = (name) => (name.includes(":") ? name : name + ":latest");

export async function listModels(id) {
  if (!Object.hasOwn(PROVIDERS, id)) throw new Error("Unknown provider.");
  const { kind, label } = PROVIDERS[id];
  if (kind === "ollama") {
    const data = await call(`${OLLAMA_URL}/api/tags`, { name: "Ollama" });
    const local = (data.models || []).map((m) => ({ name: m.name, downloaded: true, size: m.size }));
    const have = new Set(local.map((m) => withTag(m.name)));
    return [...local, ...SUGGESTED.filter((n) => !have.has(withTag(n))).map((name) => ({ name, downloaded: false }))];
  }
  checkReady(id);
  const opts = { headers: authHeaders(id), name: label };
  let names;
  if (kind === "gemini") {
    const data = await call(`${baseFor(id)}/models?pageSize=1000`, opts);
    names = (data.models || [])
      .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
      .map((m) => m.name.replace(/^models\//, ""));
  } else {
    const data = await call(`${baseFor(id)}/models${kind === "anthropic" ? "?limit=1000" : ""}`, opts);
    names = (Array.isArray(data) ? data : data.data || []).map((m) => m.id);
  }
  return names.sort().map((name) => ({ name }));
}

// Streams Ollama's progress lines straight to the browser.
export async function pullModel(model, res) {
  if (!/^[\w.\-/:]{1,200}$/.test(model || "")) throw new Error("That is not a valid model name.");
  const abort = new AbortController();
  res.on("close", () => abort.abort());
  let r;
  try {
    r = await fetch(`${OLLAMA_URL}/api/pull`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, stream: true }),
      signal: abort.signal,
    });
  } catch {
    throw new Error(`Can't reach Ollama at ${OLLAMA_URL}. Is it installed and running?`);
  }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Ollama error " + r.status);
  res.writeHead(200, { "Content-Type": "application/x-ndjson" });
  try {
    for await (const chunk of r.body) res.write(chunk);
  } catch (e) {
    if (!abort.signal.aborted) res.write(JSON.stringify({ error: e.message }) + "\n");
  }
  res.end();
}

// ---------- Chat: every adapter takes and returns the page's message format ----------
const blocksOf = (m) => (typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content);
const textOf = (blocks) => blocks.filter((b) => b.type === "text").map((b) => b.text).join(" ");
const parseArgs = (a) => {
  if (typeof a !== "string") return a || {};
  try {
    return JSON.parse(a);
  } catch {
    return {};
  }
};
const fnTools = (tools) =>
  tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } }));
const newId = (i) => "call_" + Date.now() + "_" + i;

// OpenAI-compatible APIs
function toOpenAIMessages(system, messages) {
  const out = [{ role: "system", content: system }];
  for (const m of messages) {
    const blocks = blocksOf(m);
    const text = textOf(blocks);
    if (m.role === "assistant") {
      const calls = blocks.filter((b) => b.type === "tool_use");
      const msg = { role: "assistant", content: text || null };
      // b.raw keeps any provider-specific fields that must be echoed back.
      if (calls.length)
        msg.tool_calls = calls.map((b) => b.raw || { id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.input || {}) } });
      out.push(msg);
    } else {
      const images = [];
      for (const b of blocks) {
        if (b.type !== "tool_result") continue;
        out.push({ role: "tool", tool_call_id: b.tool_use_id, content: String(b.content) });
        if (b.image) images.push({ type: "image_url", image_url: { url: `data:${b.image.mime};base64,${b.image.data}` } });
      }
      if (text) out.push({ role: "user", content: text });
      if (images.length) out.push({ role: "user", content: [{ type: "text", text: "Here is the latest screenshot." }, ...images] });
    }
  }
  return out;
}

async function chatOpenAI(id, model, system, messages, tools) {
  const data = await call(`${baseFor(id)}/chat/completions`, {
    headers: authHeaders(id),
    name: PROVIDERS[id].label,
    body: { model, messages: toOpenAIMessages(system, messages), tools: fnTools(tools) },
  });
  const msg = data.choices?.[0]?.message || {};
  const content = msg.content?.trim() ? [{ type: "text", text: msg.content.trim() }] : [];
  (msg.tool_calls || []).forEach((c, i) => {
    const callId = c.id || newId(i);
    content.push({ type: "tool_use", id: callId, name: c.function.name, input: parseArgs(c.function.arguments), raw: { ...c, id: callId, type: "function" } });
  });
  return content;
}

// Anthropic: the page format is already close to theirs
async function chatAnthropic(id, model, system, messages, tools) {
  const converted = messages.map((m) => ({
    role: m.role,
    content: blocksOf(m).map((b) => {
      if (b.type !== "tool_result" || !b.image) return b;
      const { image, ...rest } = b;
      return {
        ...rest,
        content: [
          { type: "text", text: String(b.content) },
          { type: "image", source: { type: "base64", media_type: image.mime, data: image.data } },
        ],
      };
    }),
  }));
  const data = await call(`${baseFor(id)}/messages`, {
    headers: authHeaders(id),
    name: PROVIDERS[id].label,
    body: { model, max_tokens: 8192, system, messages: converted, tools },
  });
  return data.content || []; // returned whole so thinking blocks can be echoed back
}

// Gemini
function toGeminiContents(messages) {
  const nameById = {};
  return messages.map((m) => {
    const parts = [],
      imgs = [];
    for (const b of blocksOf(m)) {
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
    return { role: m.role === "assistant" ? "model" : "user", parts };
  });
}

async function chatGemini(id, model, system, messages, tools) {
  const functionDeclarations = tools.map((t) => {
    const d = { name: t.name, description: t.description };
    if (Object.keys(t.input_schema?.properties || {}).length) d.parameters = t.input_schema;
    return d;
  });
  const data = await call(`${baseFor(id)}/models/${encodeURIComponent(model)}:generateContent`, {
    headers: authHeaders(id),
    name: PROVIDERS[id].label,
    body: { systemInstruction: { parts: [{ text: system }] }, contents: toGeminiContents(messages), tools: [{ functionDeclarations }] },
  });
  const content = [];
  (data.candidates?.[0]?.content?.parts || []).forEach((p, i) => {
    if (p.text) content.push({ type: "text", text: p.text });
    if (p.functionCall)
      content.push({ type: "tool_use", id: newId(i), name: p.functionCall.name, input: p.functionCall.args || {}, sig: p.thoughtSignature });
  });
  return content;
}

// Ollama
function toOllamaMessages(system, messages) {
  const out = [{ role: "system", content: system }];
  const nameById = {};
  for (const m of messages) {
    const blocks = blocksOf(m);
    const text = textOf(blocks);
    if (m.role === "assistant") {
      const calls = blocks.filter((b) => b.type === "tool_use");
      calls.forEach((b) => (nameById[b.id] = b.name));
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

async function chatOllama(id, model, system, messages, tools) {
  const send = (withTools) =>
    call(`${OLLAMA_URL}/api/chat`, {
      name: "Ollama",
      body: { model, stream: false, messages: toOllamaMessages(system, messages), ...(withTools ? { tools: fnTools(tools) } : {}) },
    });
  let data;
  try {
    data = await send(true);
  } catch (e) {
    if (!/does not support tools/i.test(e.message)) throw e;
    data = await send(false); // chat-only models can still talk
  }
  const msg = data.message || {};
  const content = msg.content?.trim() ? [{ type: "text", text: msg.content.trim() }] : [];
  (msg.tool_calls || []).forEach((c, i) =>
    content.push({ type: "tool_use", id: newId(i), name: c.function.name, input: parseArgs(c.function.arguments) }),
  );
  return content;
}

const withoutImages = (messages) =>
  messages.map((m) =>
    !Array.isArray(m.content)
      ? m
      : {
          ...m,
          content: m.content.map(({ image, ...b }) =>
            image ? { ...b, content: `${b.content} (This model cannot see images, so nothing was visually checked.)` } : b,
          ),
        },
  );

export async function chat(system, messages, tools) {
  const { provider, model } = current();
  if (!model) throw new Error("Choose a model first.");
  const { kind } = PROVIDERS[provider];
  if (kind !== "ollama") checkReady(provider);
  const adapter = { openai: chatOpenAI, anthropic: chatAnthropic, gemini: chatGemini, ollama: chatOllama }[kind];
  let content;
  try {
    content = await adapter(provider, model, system, messages, tools);
  } catch (e) {
    if (!/image|vision|multimodal/i.test(e.message)) throw e;
    content = await adapter(provider, model, system, withoutImages(messages), tools); // text-only model
  }
  return content.length ? content : [{ type: "text", text: "Sorry, I have nothing to say to that." }];
}
