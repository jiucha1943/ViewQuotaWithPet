const { EventEmitter } = require("node:events");
const { resolve } = require("./contract");
const priorities = { random: 1, event: 2, user: 3 };
class PetPlayer extends EventEmitter {
  constructor(
    pack,
    { now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout } = {},
  ) {
    super();
    Object.assign(this, { pack, now, setTimer, clearTimer });
    this.base = "Idle";
    this.active = null;
    this.visible = true;
    this.dragging = false;
    this.serial = 0;
    this.baseStartedAt = now();
  }
  snapshot() {
    const a = this.active;
    return {
      name: a?.name || this.base,
      source: a?.source || "base",
      token: a?.token || 0,
      startedAt: a?.startedAt ?? this.baseStartedAt,
      visible: this.visible,
      clip: resolve(this.pack, a?.name || this.base),
    };
  }
  publish() {
    this.emit("change", this.snapshot());
  }
  finish(reason = "finished") {
    if (this.timer) this.clearTimer(this.timer);
    this.timer = null;
    const old = this.active;
    this.active = null;
    this.baseStartedAt = this.now();
    if (old) this.emit("ended", { ...old, reason });
  }
  request(name, source = "event") {
    const clip = resolve(this.pack, name);
    if (!priorities[source]) throw Error("Invalid animation source");
    if (!this.visible || (this.dragging && !name.startsWith("Drag")))
      return null;
    if (this.active && priorities[source] < priorities[this.active.source])
      return null;
    if (this.active?.name === name) {
      if (priorities[source] > priorities[this.active.source])
        this.active.source = source;
      return this.active.token;
    }
    this.finish("interrupted");
    const token = ++this.serial;
    this.active = { name, source, token, startedAt: this.now() };
    if (!clip.loop) {
      this.timer = this.setTimer(() => {
        if (this.active?.token === token) {
          this.finish();
          this.publish();
        }
      }, clip.durationMs);
      this.timer.unref?.();
    }
    this.publish();
    return token;
  }
  cancel(token) {
    if (token != null && this.active?.token === token) {
      this.finish("cancelled");
      this.publish();
    }
  }
  setBase(name) {
    if (!["Idle", "LongBreak"].includes(name)) throw Error("Invalid base");
    if (name !== this.base) {
      this.base = name;
      this.baseStartedAt = this.now();
      this.publish();
    }
  }
  beginDrag() {
    this.dragging = true;
    this.finish("drag");
    this.publish();
  }
  drag(direction) {
    if (!this.dragging) return;
    if (direction)
      this.request(direction > 0 ? "DragRight" : "DragLeft", "user");
    else if (this.active?.name.startsWith("Drag")) {
      this.finish("stationary");
      this.publish();
    }
  }
  endDrag() {
    this.dragging = false;
    if (this.active?.name.startsWith("Drag")) this.finish("drop");
    this.publish();
  }
  setVisible(value) {
    this.visible = value;
    if (!value) {
      this.dragging = false;
      this.finish("hidden");
    }
    this.publish();
  }
  setPack(pack) {
    this.finish("selection");
    this.pack = pack;
    this.baseStartedAt = this.now();
    this.publish();
  }
  dispose() {
    this.finish("dispose");
    this.removeAllListeners();
  }
}
module.exports = { PetPlayer };
