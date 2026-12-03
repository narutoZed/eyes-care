const test = require('node:test');
const assert = require('node:assert/strict');
const {Clock, FOCUS, BREAK, nextSlot} = require('./clock.cjs');
const date = time => Date.parse('2026-12-02T' + time + ':00+08:00');

test('Shanghai work blocks include their last reminder and skip lunch and weekends', () => {
  for (const [before,after] of [['08:30','09:45'],['09:45','10:30'],['11:59','12:00'],['12:00','14:15'],['17:15','18:00']])
    assert.equal(nextSlot(date(before)), date(after));
  assert.equal(nextSlot(Date.parse('2026-12-04T18:00:00+08:00')), Date.parse('2026-12-07T09:45:00+08:00'));
});

test('work reminders run once, last sixty seconds, and do not replay on wake', () => {
  const t = date('09:45'), clock = new Clock({},t-1000);
  assert.equal(clock.tick(t),'rest');
  assert.equal(clock.tick(t+BREAK-1),'');
  assert.equal(clock.tick(t+BREAK),'finish');
  clock.tick(t-1); assert.equal(clock.tick(t),'');
  assert.equal(new Clock({},t-1000).tick(t+20000),'');
  const paused = new Clock({},t-1); paused.toggle(t-1);
  assert.equal(paused.tick(t),'');
});

test('manual pause, interrupted focus, restore and scene rotation', () => {
  const t = date('12:30'), c = new Clock({},t);
  c.setMode('manual'); c.toggle(t); c.toggle(t+1000);
  assert.equal(c.left,FOCUS-1000);
  c.toggle(t+3000); c.startRest(t+4000);
  assert.equal(c.last,'lake'); assert.equal(c.deadline,0);
  c.finish(t+4500); assert.equal(c.deadline,t+4500+FOCUS-2000);
  const restored = new Clock(c.save(),t+5000);
  assert.equal(restored.tick(restored.deadline),'rest');
  assert.equal(restored.last,'bamboo'); assert.equal(restored.left,FOCUS);
  restored.tick(restored.end); assert.equal(restored.deadline,0);
  restored.scene = 'reef'; restored.startRest(t+FOCUS+BREAK+6000); assert.equal(restored.last,'reef');
});
