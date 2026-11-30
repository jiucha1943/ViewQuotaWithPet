class RandomActions {
  constructor(
    player,
    settings,
    {
      random = Math.random,
      setTimer = setTimeout,
      clearTimer = clearTimeout,
      now = Date.now,
    } = {},
  ) {
    Object.assign(this, {
      player,
      settings,
      random,
      setTimer,
      clearTimer,
      now,
    });
    this.onEnded = (action) => {
      if (action.token === this.token) {
        this.token = null;
        this.schedule();
      }
    };
    player.on("ended", this.onEnded);
    this.schedule();
  }
  schedule() {
    if (this.timer) this.clearTimer(this.timer);
    this.timer = null;
    if (this.disposed || !this.settings.randomEnabled || !this.player.visible)
      return;
    const { randomMinMinutes: min, randomMaxMinutes: max } = this.settings;
    const delay =
        (min * 60 + Math.floor(this.random() * ((max - min) * 60 + 1))) * 1000,
      due = this.now() + delay;
    const arm = () => {
      if (this.now() < due) {
        this.timer = this.setTimer(arm, Math.min(due - this.now(), 2147483647));
        this.timer.unref?.();
        return;
      }
      this.timer = null;
      if (this.player.active || this.player.dragging) {
        this.schedule();
        return;
      }
      this.token = this.player.request(
        this.random() < 0.5 ? "Random1" : "Random2",
        "random",
      );
      if (!this.token) this.schedule();
    };
    arm();
  }
  configure(settings) {
    this.settings = settings;
    this.schedule();
  }
  dispose() {
    this.disposed = true;
    if (this.timer) this.clearTimer(this.timer);
    this.player.off("ended", this.onEnded);
  }
}
module.exports = { RandomActions };
