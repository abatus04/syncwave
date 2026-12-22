import test from 'node:test';
import assert from 'node:assert/strict';
import { ratePlan, computeActualPosition, schedulePlay, resetPlaybackEngine,
  getActualPositionSec, tryRateCorrection } from '../src/playbackEngine.js';

test('rate correction converges for both signs, then returns to normal speed', () => {
  for (const ms of [-200, -120, -80, 80, 120, 200]) {
    const anchor = { audioContextTime: 10, bufferOffsetSec: 20 + ms / 1000, ...ratePlan(ms) };
    assert.ok(anchor.rate >= 0.96 && anchor.rate <= 1.04);
    assert.ok(Math.abs(computeActualPosition(anchor, 12.5) - (22.5 + ms / 2000)) < 1e-9);
    assert.ok(Math.abs(computeActualPosition(anchor, 15) - 25) < 1e-9);
    assert.ok(Math.abs(computeActualPosition(anchor, 25) - 35) < 1e-9);
  }
});

test('large or invalid drift falls back to the seek path', () => {
  for (const ms of [201, -201, NaN, Infinity, 0]) assert.equal(ratePlan(ms), null);
});

test('Web Audio automation re-anchors without restarting and rejects stale or ending tracks', (t) => {
  const changes = [];
  let starts = 0;
  const ctx = {
    currentTime: 10,
    createGain: () => ({ connect() {} }),
    createBufferSource: () => ({
      connect() {}, start() { starts++; }, stop() {}, disconnect() {},
      playbackRate: {
        cancelScheduledValues(time) { changes.push(['cancel', time]); },
        setValueAtTime(value, time) { changes.push([value, time]); },
      },
    }),
  };
  globalThis.window = { AudioContext: function () { return ctx; } };
  t.after(() => { resetPlaybackEngine(); delete globalThis.window; });
  schedulePlay({ duration: 30 }, 3, Date.now() - 100, 0, 4);
  ctx.currentTime = 12;
  assert.equal(tryRateCorrection(100, 3), false);
  assert.equal(tryRateCorrection(100, 4), true);
  assert.deepEqual(changes, [['cancel', 12], [0.98, 12], [1, 17]]);
  ctx.currentTime = 18;
  assert.ok(Math.abs(getActualPositionSec() - 10.9) < 1e-9);
  assert.equal(starts, 1);
  ctx.currentTime = 35;
  assert.equal(tryRateCorrection(-100, 4), false);
  resetPlaybackEngine();
  assert.equal(tryRateCorrection(100, 4), false);
});
