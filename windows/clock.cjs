'use strict';

const FOCUS = 45 * 60 * 1000;
const BREAK = 60 * 1000;
const SLOTS = [585, 630, 675, 720, 855, 900, 945, 990, 1035, 1080];
const PERIODS = [SLOTS.slice(0,4), SLOTS.slice(4)].map(slots => ({
  start: slots[0] - FOCUS / 60000, end: slots.at(-1), slots
}));
const OFFSET = 8 * 3600000;
const DAY = 86400000;
const SCENES = {lake:'雾湖', bamboo:'竹雨', coast:'海岸', meadow:'草甸', snow:'雪居', reef:'浅海'};
const names = Object.keys(SCENES);
const following = scene => names[(names.indexOf(scene) + 1) % names.length];
const isScene = id => Object.hasOwn(SCENES, id);
const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;

function slotsOn(day) {
  const weekday = new Date(day).getUTCDay();
  return weekday === 0 || weekday === 6 ? [] : SLOTS.map(min => day - OFFSET + min * 60000);
}
const localDay = now => Math.floor((now + OFFSET) / DAY) * DAY;

function nextSlot(now) {
  for (let day = localDay(now); ; day += DAY) {
    const next = slotsOn(day).find(slot => slot > now);
    if (next !== undefined) return next;
  }
}

class Clock {
  constructor(saved = {}, now = Date.now()) {
    this.mode = saved.mode === 'manual' ? 'manual' : 'schedule';
    this.muted = saved.muted === true;
    this.left = Math.max(0, Math.min(FOCUS, finite(saved.left, FOCUS)));
    this.deadline = this.mode === 'manual' && finite(saved.deadline, 0) > now ? saved.deadline : 0;
    if (saved.deadline && !this.deadline) this.left = FOCUS;
    this.scene = isScene(saved.scene) ? saved.scene : 'rotate';
    this.last = isScene(saved.last) ? saved.last : null;
    this.lastSlot = finite(saved.lastSlot, 0);
    this.end = 0;
    this.resume = false;
    this.previous = now;
  }
  save() {
    const {mode, muted, left, deadline, scene, last, lastSlot} = this;
    return {mode, muted, left, deadline, scene, last, lastSlot};
  }
  startRest(now) {
    if (this.end) return false;
    this.resume = !!this.deadline;
    if (this.resume) this.left = Math.max(0, this.deadline - now);
    this.deadline = 0;
    this.end = now + BREAK;
    this.last = this.scene === 'rotate' ? following(this.last) : this.scene;
    return true;
  }
  finish(now) {
    if (!this.end) return false;
    this.end = 0;
    if (this.resume && this.mode === 'manual') this.deadline = now + this.left;
    this.resume = false;
    return true;
  }
  tick(now) {
    const previous = this.previous;
    this.previous = now;
    if (this.end) return now >= this.end && this.finish(now) ? 'finish' : '';
    if (this.mode === 'manual') {
      if (!this.deadline || now < this.deadline) return '';
      const late = now - this.deadline;
      this.deadline = 0; this.left = FOCUS;
      if (late >= 15000) return 'update';
    } else {
      if (this.muted || previous >= now) return '';
      const slot = slotsOn(localDay(now)).find(t => previous < t && t <= now && now - t < 15000);
      if (!slot || slot === this.lastSlot) return '';
      this.lastSlot = slot;
    }
    this.startRest(now);
    return 'rest';
  }
  toggle(now) {
    if (this.end) return;
    if (this.mode === 'schedule') this.muted = !this.muted;
    else if (this.deadline) {
      this.left = Math.max(0, this.deadline - now); this.deadline = 0;
    } else this.deadline = now + this.left;
  }
  setMode(mode, now = Date.now()) {
    if (this.end || !['schedule','manual'].includes(mode) || this.mode === mode) return;
    if (this.mode === 'manual' && this.deadline) this.toggle(now);
    this.mode = mode;
  }
  snapshot(now) {
    const next = nextSlot(now);
    return {...this.save(), now, end:this.end, next, periods:PERIODS, focusMs:FOCUS, breakMs:BREAK,
      waiting:this.mode === 'schedule' && now < next - FOCUS,
      ms:this.end ? Math.max(0,this.end-now) : this.mode === 'manual' ?
        (this.deadline ? Math.max(0,this.deadline-now) : this.left) : next-now};
  }
}
module.exports = {Clock, FOCUS, BREAK, SCENES, following, isScene, nextSlot};
