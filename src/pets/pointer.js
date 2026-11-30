class PetPointer {
  constructor(
    player,
    {
      move = () => {},
      persist = () => {},
      now = Date.now,
      setTimer = setTimeout,
      clearTimer = clearTimeout,
      doubleClickMs = 500,
      dragX = 4,
      dragY = 4,
    } = {},
  ) {
    Object.assign(this, {
      player,
      move,
      persist,
      now,
      setTimer,
      clearTimer,
      doubleClickMs,
      dragX,
      dragY,
    });
  }
  down(point) {
    this.doubleCandidate = Boolean(
      this.click &&
        this.now() - this.clickAt <= this.doubleClickMs &&
        Math.abs(point.x - this.clickPoint.x) < this.dragX &&
        Math.abs(point.y - this.clickPoint.y) < this.dragY,
    );
    if (this.doubleCandidate) this.clearTimer(this.click);
    this.downAt = this.now();
    this.origin = point;
    this.last = point;
    this.moved = false;
  }
  motion(point) {
    if (!this.origin) return;
    if (point.x === this.last.x && point.y === this.last.y) return;
    if (
      !this.moved &&
      (Math.abs(point.x - this.origin.x) >= this.dragX ||
        Math.abs(point.y - this.origin.y) >= this.dragY)
    ) {
      this.moved = true;
      this.clearClick();
      this.player.beginDrag();
    }
    if (this.moved) {
      const dx = point.x - this.last.x,
        dy = point.y - this.last.y;
      this.move(dx, dy);
      this.player.drag(Math.sign(dx));
      if (this.still) this.clearTimer(this.still);
      this.still = this.setTimer(() => this.player.drag(0), 120);
      this.still.unref?.();
    }
    this.last = point;
  }
  up(point) {
    if (!this.origin) return;
    this.motion(point);
    const held = this.now() - this.downAt;
    this.origin = null;
    if (this.still) this.clearTimer(this.still);
    this.still = null;
    if (this.moved) {
      this.player.endDrag();
      this.persist();
      return;
    }
    if (held >= 500) {
      this.clearClick();
      return;
    }
    if (
      this.doubleCandidate &&
      Math.abs(point.x - this.clickPoint.x) < this.dragX &&
      Math.abs(point.y - this.clickPoint.y) < this.dragY
    ) {
      this.clearClick();
      this.player.request("DoubleClicked", "user");
    } else {
      this.clearClick();
      this.clickAt = this.now();
      this.clickPoint = point;
      this.click = this.setTimer(() => {
        this.click = null;
        this.player.request("Clicked", "user");
      }, this.doubleClickMs);
      this.click.unref?.();
    }
  }
  clearClick() {
    if (this.click) this.clearTimer(this.click);
    this.click = null;
    this.doubleCandidate = false;
  }
  cancel() {
    this.origin = null;
    this.clearClick();
    if (this.still) this.clearTimer(this.still);
    this.still = null;
    this.player.endDrag();
  }
}
module.exports = { PetPointer };
