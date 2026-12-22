import { notes } from "./tools.js";
import { blender, local, mt } from "./api.js";
import { say } from "./voice.js";
import { approve } from "./dom.js";

const MAX_INSPECTIONS = 4; // looks per request
let inspections = 0;
export const resetInspections = () => (inspections = 0);

export const run = {
  screenshot: () => mt("screenshot"),
  list_windows: () => mt("windows"),
  focus_window: (a) => mt("focus", { window: a.window }),
  list_buttons: (a) => mt("elements", { window: a.window }),
  click_button: (a) => mt("click_name", a),
  mouse_click: (a) => mt("click", a),
  mouse_move: (a) => mt("move", a),
  scroll: (a) => mt("scroll", a),
  type_text: (a) => mt("type", a),
  press_key: (a) => mt("key", { key: a.key }),
  blender_design: (a) => blender("design", a),
  blender_add: (a) => blender("add", a),
  blender_mesh: (a) => blender("mesh", a),
  blender_run_code: async (a) => {
    const code = String(a.code ?? "");
    if (!(await approve("Run this code in Blender?", a.purpose, code)))
      return "The user said no, so nothing was run. Do not try it again unless they ask.";
    return blender("code", { code });
  },
  blender_modify: (a) => blender("modify", a),
  blender_delete: (a) => blender("delete", a),
  blender_list: () => blender("list"),
  blender_clear: () =>
    confirm("Jarvis wants to delete every object in the Blender scene. Allow?")
      ? blender("clear")
      : "The user said no.",
  blender_render: () => blender("render"),
  blender_inspect: async () => {
    if (inspections >= MAX_INSPECTIONS)
      return "Inspection limit reached. Stop editing and tell the user what still looks wrong.";
    inspections++;
    return blender("inspect");
  },
  blender_finish: (a) => blender("finish", a),
  blender_visual_mode: (a) => blender("mode", a),
  create_folder: ({ path }) => local({ action: "create_folder", path }),
  write_file: ({ path, content }) => local({ action: "write_file", path, content }),
  read_file: ({ path }) => local({ action: "read_file", path }),
  remember: ({ text }) => local({ action: "remember", content: text }),
  list_files: ({ path }) => local({ action: "list_files", path }),
  open_app: ({ app }) =>
    app === "blender" || confirm(`Jarvis wants to open ${app}. Allow?`)
      ? local({ action: "open_app", app })
      : "The user said no.",
  get_time: () => new Date().toString(),
  open_website: ({ url }) => {
    const u = /^https?:\/\//.test(url) ? url : "https://" + url;
    const w = window.open(u, "_blank");
    return w ? "Opened " + u : "Browser blocked the popup. Allow popups for this site.";
  },
  set_timer: ({ seconds, label }) => {
    setTimeout(() => say(`Your ${label || "timer"} is done.`), seconds * 1000);
    return `Timer set for ${seconds} seconds.`;
  },
  save_note: ({ text }) => {
    localStorage.setItem("jarvis-notes", JSON.stringify([...notes(), text]));
    return "Saved.";
  },
  list_notes: () => notes().join("\n") || "No notes yet.",
};
