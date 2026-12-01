const canvas = document.querySelector("#pet"),
  view = new PetCanvas(canvas),
  api = window.petApp;
let selected,
  pressed = false,
  latest,
  loading;
async function update(value) {
  if (value.appName) document.title = value.appName;
  latest = value.scene;
  // The artwork size comes from the setting, not rounded native window bounds.
  if (value.size) {
    canvas.style.width = value.size.width + "px";
    canvas.style.height = value.size.height + "px";
  }
  if (value.pack && selected !== value.pack.id) {
    selected = value.pack.id;
    canvas.setAttribute("aria-label", value.pack.displayName);
    loading = view.load(value.pack);
  }
  if (loading) await loading;
  view.show(latest);
}
api.subscribe((value) => void update(value));
api.get().then(update);
function hit(event) {
  const rect = canvas.getBoundingClientRect();
  return view.hit(event.clientX - rect.left, event.clientY - rect.top);
}
document.addEventListener("pointermove", (e) =>
  api.pointer("hover", pressed || hit(e)),
);
canvas.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || !hit(e)) return;
  pressed = true;
  canvas.setPointerCapture(e.pointerId);
  api.pointer("down", true);
});
canvas.addEventListener("pointerup", (e) => {
  if (!pressed) return;
  pressed = false;
  api.pointer("up", hit(e));
  if (canvas.hasPointerCapture(e.pointerId))
    canvas.releasePointerCapture(e.pointerId);
});
canvas.addEventListener("lostpointercapture", () => {
  if (pressed) {
    pressed = false;
    api.pointer("cancel", false);
  }
});
canvas.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (hit(e)) api.pointer("menu", true);
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) view.show({ ...view.scene, visible: false });
  else api.get().then(update);
});
