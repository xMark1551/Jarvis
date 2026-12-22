import { add, setState } from "./dom.js";
import { tools } from "./tools.js";
import { run, resetInspections } from "./runners.js";
import { say } from "./voice.js";

/* ---------- Brain: talk to the server, run tools, repeat ---------- */
export let history = [],
  stopFlag = false;
export async function ask(text) {
  stopFlag = false;
  resetInspections();
  const safe = history.length;
  history.push({ role: "user", content: text });
  add("you", text);
  setState("thinking");
  try {
    for (let i = 0; i < 20; i++) {
      if (stopFlag) {
        history.length = safe;
        add("sys", "Stopped.");
        return setState("idle");
      }
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: history, tools }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error?.message || data.error || r.status);
      history.push({ role: "assistant", content: data.content });
      const uses = data.content.filter((b) => b.type === "tool_use");
      uses.forEach((u) => add("sys", "Working: " + u.name.replace(/_/g, " ") + "…"));
      if (!uses.length) {
        const reply = data.content
          .filter((b) => b.type === "text")
          .map((b) => b.text)
          .join(" ");
        add("jarvis", reply);
        return say(reply);
      }
      const results = [];
      for (const u of uses) {
        // one at a time, in order, so you can watch each step
        if (stopFlag) break;
        let o;
        try {
          o = await run[u.name](u.input);
        } catch (e) {
          o = "Error: " + e.message;
        }
        const text = typeof o === "string" ? o : o.text;
        results.push({
          type: "tool_result",
          tool_use_id: u.id,
          content: text,
          ...(o && o.image ? { image: o.image } : {}),
        });
      }
      if (stopFlag) {
        history.length = safe;
        add("sys", "Stopped.");
        return setState("idle");
      }
      history.forEach(
        (m) =>
          Array.isArray(m.content) &&
          m.content.forEach((b) => {
            if (b.type === "tool_result") delete b.image;
          }),
      ); // keep only the newest screenshot
      history.push({ role: "user", content: results });
    }
  } catch (e) {
    history.length = safe;
    add("sys", "Error: " + e.message);
    setState("idle");
  }
}

// Lets the Stop button cancel whatever Jarvis is doing.
export const halt = () => {
  stopFlag = true;
};
