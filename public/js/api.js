
export const local = (body) =>
  fetch("/api/local", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
    .then((r) => r.json())
    .then((d) => (d.error ? "Error: " + d.error : d.result));
export const blender = (command, args = {}) =>
  fetch("/api/blender", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ command, ...args }),
  })
    .then((r) => r.json())
    .then((d) => (d.error ? "Error: " + d.error : d.result));
export const mouse = (action, args = {}) =>
  fetch("/api/mouse", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, ...args }),
  }).then((r) => r.json());
export const mt = (action, args) =>
  mouse(action, args).then((d) =>
    d.error ? "Error: " + d.error : d.image ? { text: d.result, image: d.image } : d.result,
  );
