import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Quaternion } from 'three';
import { VideoLink } from '../src/game/VideoLink.js';
import { CollisionSystem } from '../src/world/CollisionSystem.js';

// Minimal stand-in for the simulation: the link only reads the drone pose.
function setup({ distance = 0, powerMw = 1600, wall = false } = {}) {
  const sim = { physics: { position: new Vector3(), quaternion: new Quaternion() } };
  const col = new CollisionSystem();
  col.addPlane(0);
  // 20 m tall concrete block between the launch point (z = 100) and the far side of the field
  if (wall) col.addBox(new Vector3(0, 10, 0), new Vector3(30, 20, 6), null, { material: 'concrete' });
  const link = new VideoLink(sim);
  link.configure({ powerMw, distance });
  link.setEnvironment({ pilot: [0, 1.7, 100], bounds: { x0: -200, x1: 200, z0: -200, z1: 200 } }, col);
  const at = (x, y, z, seconds = 1) => {
    sim.physics.position.set(x, y, z);
    for (let i = 0; i < seconds * 60; i++) link.update(1 / 60, col);
    return link;
  };
  return { link, at };
}

test('line of sight close to the receiver is clean', () => {
  const { at } = setup();
  const l = at(0, 10, 0);
  assert.ok(l.cnr > 30, `cnr ${l.cnr}`);
  assert.equal(l.noise, 0);
});

test('a building in the way degrades the picture, climbing over it recovers', () => {
  const { at } = setup({ wall: true, powerMw: 200 });
  const behind = at(0, 3, -80);
  assert.ok(behind.obstructionDb > 15, `obstruction ${behind.obstructionDb}`);
  const nBehind = behind.noise;  // `at` returns the live link object: read values before moving
  assert.ok(nBehind > 0.3, `noise behind ${nBehind}`);
  const above = at(0, 60, -80);
  assert.ok(above.obstructionDb < 1, `obstruction above ${above.obstructionDb}`);
  assert.ok(above.noise < nBehind);
});

test('remote receiver: clean high up, breaking up on the ground', () => {
  const { at } = setup({ distance: 2000 });
  const { noise: highNoise, cnr: highCnr } = at(0, 40, 0);
  const ground = at(0, 0.03, 0);
  assert.ok(highNoise < 0.1, `high ${highCnr}`);
  assert.ok(ground.groundDb > 10, `ground loss ${ground.groundDb}`);
  assert.ok(ground.cnr < highCnr - 10);
});

test('a hard crash cuts the video until reset; knocks only glitch', () => {
  const { link, at } = setup();
  at(0, 10, 0);
  link.impact(6);
  assert.ok(link.glitch > 0.4 && link.lost === 0);
  link.crash(4);
  assert.equal(link.lost, 0);
  link.crash(15);
  assert.equal(link.lost, 1);
  assert.equal(at(0, 10, 0, 0.2).noise, 1);
  link.reset();
  assert.equal(at(0, 10, 0, 0.2).noise, 0);
});

test('more VTX power gives a proportionally stronger signal', () => {
  const a = setup({ powerMw: 25 }).at(0, 10, -50).rssi;
  const b = setup({ powerMw: 1600 }).at(0, 10, -50).rssi;
  assert.ok(Math.abs(b - a - 10 * Math.log10(1600 / 25)) < 0.5, `${a} ${b}`);
});
