const { EventEmitter } = require("node:events");
const { getAnimation, resolveAnimation } = require("./animations");
const priorities = { random: 1, event: 2, user: 3 };
class PetPlayer extends EventEmitter {
  constructor(
    resources,
    { now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout } = {},
  ) {
    super();
    resolveAnimation(resources, "Idle");
    Object.assign(this, { resources, now, setTimer, clearTimer });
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
      clip: resolveAnimation(this.resources, a?.name || this.base),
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
    const animation = getAnimation(name),
      clip = resolveAnimation(this.resources, name);
    if (!priorities[source]) throw Error("Invalid animation source");
    if (!this.visible || (this.dragging && !animation.drag)) return null;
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
    if (!animation.loop) {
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
    if (!getAnimation(name).base) throw Error("Invalid base");
    resolveAnimation(this.resources, name);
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
    else if (this.active && getAnimation(this.active.name).drag) {
      this.finish("stationary");
      this.publish();
    }
  }
  endDrag() {
    this.dragging = false;
    if (this.active && getAnimation(this.active.name).drag) this.finish("drop");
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
  setResources(resources) {
    resolveAnimation(resources, this.base);
    this.finish("selection");
    this.resources = resources;
    this.baseStartedAt = this.now();
    this.publish();
  }
  dispose() {
    this.finish("dispose");
    this.removeAllListeners();
  }
}
module.exports = { PetPlayer };
