import { $, add, orb, setState } from "./dom.js";
import { ask } from "./brain.js";

/* ---------- Voice out ---------- */
export function say(text) {
  return new Promise((done) => {
    speechSynthesis.cancel();
    pauseEars();
    const u = new SpeechSynthesisUtterance(text);
    u.onstart = () => setState("speaking");
    u.onend = u.onerror = () => {
      setState("idle");
      resumeEars();
      done();
    };
    speechSynthesis.speak(u);
  });
}

/* ---------- Voice in (Chrome / Edge / Safari) ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec,
  wakeMode = false,
  ears = false;
if (!SR) add("sys", "Speech recognition needs Chrome, Edge or Safari. You can still type.");
function listen(continuous) {
  if (!SR) return;
  rec = new SR();
  rec.lang = "en-US";
  rec.continuous = continuous;
  rec.interimResults = false;
  rec.onstart = () => {
    ears = true;
    if (!continuous) setState("listening");
  };
  rec.onresult = (e) => {
    const text = e.results[e.results.length - 1][0].transcript.trim();
    if (!continuous) return ask(text);
    const m = text.toLowerCase().match(/jarvis[,.!]?\s*(.*)/);
    if (m && m[1]) ask(m[1]);
  };
  rec.onend = () => {
    ears = false;
    if (wakeMode && orb.dataset.s === "idle") listen(true);
    else if (orb.dataset.s === "listening") setState("idle");
  };
  rec.onerror = () => {};
  rec.start();
}
const pauseEars = () => {
  if (rec && ears) {
    rec.onend = null;
    rec.abort();
    ears = false;
  }
};
const resumeEars = () => {
  if (wakeMode) setTimeout(() => listen(true), 300);
};
orb.onclick = () => {
  speechSynthesis.cancel();
  pauseEars();
  wakeMode = false;
  $("wake").checked = false;
  listen(false);
};
orb.onkeydown = (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    orb.click();
  }
};
$("wake").onchange = (e) => {
  wakeMode = e.target.checked;
  pauseEars();
  if (wakeMode) {
    listen(true);
    setState("idle", "Say “Jarvis, …”");
  } else setState("idle");
};
