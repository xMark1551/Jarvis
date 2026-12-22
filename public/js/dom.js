
export const $ = (id) => document.getElementById(id);
export const orb = $("orb"),
  statusEl = $("status"),
  log = $("log");
export const setState = (s, text) => {
  orb.dataset.s = s;
  statusEl.textContent =
    text ?? { idle: "Tap the orb and speak", listening: "Listening…", thinking: "Thinking…", speaking: "" }[s];
};
export const add = (cls, text) => {
  const d = document.createElement("div");
  d.className = "msg " + cls;
  d.textContent = text;
  log.append(d);
  log.scrollTop = log.scrollHeight;
};

// Shows code to the user and waits for a yes or no. Escape counts as no.
const RISKY =
  /\b(os|sys|subprocess|shutil|socket|urllib|requests|ctypes|pathlib|importlib|builtins)\b|__import__|\beval\s*\(|\bexec\s*\(|\bopen\s*\(|\.unlink|rmtree|bpy\.ops\.wm\.(quit_blender|save|open|read|link|append)|bpy\.ops\.(export|import)_/;
export function approve(title, why, code) {
  const dlg = $("approve");
  $("ap-title").textContent = title;
  $("ap-why").textContent = why || "";
  $("ap-code").textContent = code;
  $("ap-warn").hidden = !RISKY.test(code);
  return new Promise((resolve) => {
    const finish = (ok) => {
      dlg.close();
      resolve(ok);
    };
    $("ap-yes").onclick = () => finish(true);
    $("ap-no").onclick = () => finish(false);
    dlg.oncancel = (e) => {
      e.preventDefault();
      finish(false);
    };
    dlg.showModal();
    $("ap-no").focus();
  });
}
