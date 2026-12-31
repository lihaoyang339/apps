import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  InputManager, DEFAULT_GAMEPAD, applyResponseCurve, applyRadialDeadzone, applyAxisDeadzone,
} from '../src/input/InputManager.js';

// InputManager needs a browser only for its event bindings; the shaping pipeline is pure and can be
// exercised on an object that shares its prototype.
function makeInput(overrides = {}) {
  const im = Object.create(InputManager.prototype);
  im.gamepadCfg = structuredClone(DEFAULT_GAMEPAD);
  Object.assign(im.gamepadCfg, overrides);
  im.throttleValue = 0;
  im._throttleGate = false;
  im.hoverThrottle = 0.286;
  im.raw = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
  im.sticks = { roll: 0, pitch: 0, yaw: 0, throttle: 0, climb: 0 };
  return im;
}

test('response curves are monotonic and preserve full stick', () => {
  for (const curve of ['linear', 'gentle', 'smooth']) {
    assert.equal(applyResponseCurve(1, curve), 1);
    assert.equal(applyResponseCurve(-1, curve), -1);
    assert.equal(applyResponseCurve(0, curve), 0);
    let prev = 0;
    for (let x = 0.05; x <= 1.0001; x += 0.05) {
      const y = applyResponseCurve(x, curve);
      assert.ok(y >= prev - 1e-9, `${curve} monotonic at ${x}`);
      prev = y;
    }
  }
  assert.ok(Math.abs(applyResponseCurve(0.5, 'gentle') - 0.3875) < 1e-9);
  assert.ok(applyResponseCurve(0.5, 'gentle') < applyResponseCurve(0.5, 'linear'));
  assert.ok(applyResponseCurve(0.5, 'smooth') < applyResponseCurve(0.5, 'gentle'));
});

test('radial deadzone removes centre drift and remaps the full range continuously', () => {
  assert.deepEqual(applyRadialDeadzone(0, 0, 0.08), [0, 0]);
  assert.deepEqual(applyRadialDeadzone(0.05, 0.05, 0.08), [0, 0]);
  const [x, y] = applyRadialDeadzone(1, 0, 0.08);
  assert.ok(Math.abs(x - 1) < 1e-9 && Math.abs(y) < 1e-9);
  // direction preserved
  const d = applyRadialDeadzone(0.6, 0.8, 0.08);
  const mag = Math.hypot(d[0], d[1]);
  assert.ok(Math.abs(mag - (1 - 0.08) / (1 - 0.08)) < 1e-9);
  assert.ok(Math.abs(d[0] / d[1] - 0.75) < 1e-9);
  // continuous at the deadzone edge
  assert.ok(Math.hypot(...applyRadialDeadzone(0.0801, 0, 0.08)) < 0.001);
  assert.equal(applyAxisDeadzone(0.08, 0.08), 0);
  assert.ok(applyAxisDeadzone(0.0801, 0.08) < 0.001);
  assert.equal(applyAxisDeadzone(1, 0.08), 1);
});

test('throttle hold: centre first, then integrate, hold on centre, clamp at 0/1', () => {
  const im = makeInput({ throttleRate: 0.6, throttleMode: 'hold' });
  // Starting from zero, a held stick integrates immediately (continuous, from a safe value).
  im._integrateThrottle(1, 1.0);
  assert.ok(Math.abs(im.throttleValue - 0.6) < 1e-9, `value ${im.throttleValue}`);
  im._integrateThrottle(0, 1.0); // centre for 1 s
  assert.ok(Math.abs(im.throttleValue - 0.6) < 1e-9, 'centring must not change throttle');
  im._integrateThrottle(-1, 0.5);
  assert.ok(Math.abs(im.throttleValue - 0.3) < 1e-9, `decrease ${im.throttleValue}`);
  im._integrateThrottle(-1, 10);
  assert.equal(im.throttleValue, 0, 'clamped at 0');
  im._integrateThrottle(1, 10);
  assert.equal(im.throttleValue, 1, 'clamped at 1');
  // half deflection is slower than full deflection
  const a = makeInput({ throttleRate: 0.6 });
  a._integrateThrottle(0, 0.01); a._integrateThrottle(0.5, 1);
  const b = makeInput({ throttleRate: 0.6 });
  b._integrateThrottle(0, 0.01); b._integrateThrottle(1, 1);
  assert.ok(a.throttleValue > 0 && a.throttleValue < b.throttleValue);
});

test('throttle hold: a non-zero throttle after reconnect only changes after centring', () => {
  const im = makeInput({ throttleMode: 'hold' });
  im.throttleValue = 0.55;
  im._throttleGate = false;
  im._integrateThrottle(1, 2.0);           // stick held on reconnect: no change, no jump
  assert.ok(Math.abs(im.throttleValue - 0.55) < 1e-9);
  im._integrateThrottle(0, 0.1);           // visit centre
  im._integrateThrottle(1, 0.5);           // now it may change
  assert.ok(im.throttleValue > 0.55);
});

test('throttle hold: invert reverses direction, and the command tracks the stored value', () => {
  const im = makeInput({ throttleMode: 'hold', invertThrottle: true });
  im._integrateThrottle(0, 1 / 60);
  im._integrateThrottle(1, 0.5);   // inverted: push up lowers throttle (already 0)
  assert.equal(im.throttleValue, 0);
  im._integrateThrottle(-1, 0.5);  // pull down raises it
  assert.ok(im.throttleValue > 0.2);
  const out = im.processAxes(0, 0, 0, 0.7);
  assert.ok(Math.abs(out.throttle - im.throttleValue) < 1e-12, 'stick position does not set throttle directly');
  assert.ok(out.climb < 0, 'inverted throttle also inverts the climb-deflection command');
});

test('hold mode climb command uses stick deflection for Normal Mode altitude hold', () => {
  const im = makeInput({ throttleMode: 'hold', invertThrottle: false });
  im.throttleValue = 0.42;
  const up = im.processAxes(0, 0, 0, 0.7);
  const down = im.processAxes(0, 0, 0, -0.7);
  assert.ok(up.climb > 0.1 && down.climb < -0.1);
  assert.ok(up.climb < 0.5 && down.climb > -0.5, 'climb is scaled by throttle response');
  assert.ok(Math.abs(up.throttle - 0.42) < 1e-12 && Math.abs(down.throttle - 0.42) < 1e-12);
});

test('centering throttle mode still maps a spring stick around its midpoint', () => {
  const im = makeInput({ throttleMode: 'spring', throttleMid: 0.3, deadzoneLeft: 0.08 });
  const centre = im.processAxes(0, 0, 0, 0);
  assert.ok(Math.abs(centre.throttle - 0.3) < 1e-9);
  const full = im.processAxes(0, 0, 0, 1);
  assert.ok(full.throttle > 0.6 && full.throttle < 0.7);
});

test('per-axis sensitivity defaults match the recommended Xbox configuration', () => {
  const im = makeInput();
  const g = im.axisGains;
  assert.ok(Math.abs(g.roll - 0.45) < 1e-9);
  assert.ok(Math.abs(g.pitch - 0.35) < 1e-9);
  assert.ok(Math.abs(g.yaw - 0.28) < 1e-9);
  assert.equal(im.gamepadCfg.deadzoneLeft, 0.08);
  assert.equal(im.gamepadCfg.curve, 'gentle');
  assert.equal(im.gamepadCfg.smoothing, 30);
  assert.equal(im.gamepadCfg.throttleMode, 'hold');
});
