// Shared by the desktop window and the independent settings preview.
window.PetCanvas = class {
  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d", { willReadFrequently: true });
    this.images = {};
    this.generation = 0;
  }
  async load(pack) {
    const generation = ++this.generation;
    const entries = await Promise.all(
      Object.entries(pack.images).map(
        ([key, url]) =>
          new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve([key, img]);
            img.onerror = () => reject(Error("pet.imageDecodeFailed"));
            img.src = url;
          }),
      ),
    );
    if (generation !== this.generation) return false;
    this.images = Object.fromEntries(entries);
    return true;
  }
  show(scene) {
    this.scene = scene;
    clearTimeout(this.timer);
    this.draw();
  }
  draw() {
    const scene = this.scene;
    if (!scene?.visible || !this.images[scene.clip.sheet]) return;
    const { clip } = scene,
      elapsed = Math.max(0, Date.now() - scene.startedAt),
      total = clip.durationMs;
    let offset = clip.loop ? elapsed % total : Math.min(elapsed, total - 1),
      frame = clip.frames[clip.frames.length - 1],
      left = 1;
    for (const f of clip.frames) {
      if (offset < f.durationMs) {
        frame = f;
        left = f.durationMs - offset;
        break;
      }
      offset -= f.durationMs;
    }
    const scale = window.devicePixelRatio || 1,
      rect = this.canvas.getBoundingClientRect(),
      w = Math.max(1, Math.round(rect.width * scale)),
      h = Math.max(1, Math.round(rect.height * scale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const ctx = this.context;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(
      this.images[clip.sheet],
      frame.x,
      frame.y,
      frame.width,
      frame.height,
      0,
      0,
      w,
      h,
    );
    this.frame = frame;
    if (clip.loop || elapsed < total)
      this.timer = setTimeout(() => this.draw(), Math.max(16, left));
  }
  hit(x, y) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || x < 0 || y < 0 || x >= rect.width || y >= rect.height)
      return false;
    return (
      this.context.getImageData(
        Math.min(
          this.canvas.width - 1,
          Math.floor((x / rect.width) * this.canvas.width),
        ),
        Math.min(
          this.canvas.height - 1,
          Math.floor((y / rect.height) * this.canvas.height),
        ),
        1,
        1,
      ).data[3] > 16
    );
  }
  dispose() {
    ++this.generation;
    clearTimeout(this.timer);
    this.scene = null;
    this.images = {};
  }
};
