import { $, add, setState } from "./dom.js";
import { mouse } from "./api.js";
import { ask, halt } from "./brain.js";
import "./settings.js"; // model picker: sets itself up when loaded
import "./voice.js"; // microphone and speech: sets itself up when loaded

$("ctl").onchange = async (e) => {
  const d = await mouse("enable", { on: e.target.checked });
  if (d.error) {
    e.target.checked = false;
    add("sys", d.error);
  } else
    add(
      "sys",
      d.result + (e.target.checked ? " Move the mouse to the top-left corner or press Stop to cancel." : ""),
    );
};
$("stop").onclick = async () => {
  halt();
  speechSynthesis.cancel();
  $("ctl").checked = false;
  await mouse("stop");
  add("sys", "Stopped. Mouse control is off.");
  setState("idle");
};
$("f").onsubmit = (e) => {
  e.preventDefault();
  const v = $("t").value.trim();
  if (v) {
    $("t").value = "";
    ask(v);
  }
};
