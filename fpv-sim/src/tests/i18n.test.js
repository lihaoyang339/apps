import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missingKeys, t, translate, normalizeLanguage, actionLabel } from '../src/i18n/I18n.js';

test('English and Chinese dictionaries have exactly the same keys', () => {
  const m = missingKeys();
  assert.deepEqual(m.missingInZh, [], 'keys missing in Chinese');
  assert.deepEqual(m.missingInEn, [], 'keys missing in English');
});

test('translation falls back to English and then to the key', () => {
  assert.equal(translate('no.such.key', null, 'zh'), 'no.such.key');
  assert.equal(translate('menu.freeFlight', null, 'zh'), '自由飞行');
  assert.equal(translate('menu.freeFlight', null, 'en'), 'Free Flight');
  assert.equal(translate('free.spawnN', { n: 3 }, 'zh'), '起飞点 3');
  assert.equal(translate('free.spawnN', { n: 3 }, 'en'), 'Spawn 3');
});

test('language normalisation accepts browser tags', () => {
  assert.equal(normalizeLanguage('zh-CN'), 'zh');
  assert.equal(normalizeLanguage('zh-Hans'), 'zh');
  assert.equal(normalizeLanguage('en-US'), 'en');
  assert.equal(normalizeLanguage(undefined), 'en');
});

test('action labels resolve in both languages', () => {
  assert.ok(actionLabel('throttleUp').length > 0);
  assert.equal(actionLabel('throttleUp'), 'Throttle up');
});

test('core terminology is consistent', () => {
  const zh = (k) => translate(k, null, 'zh');
  assert.equal(zh('common.fpvMode'), 'FPV 模式');
  assert.equal(zh('common.normalMode'), '普通无人机模式');
  assert.equal(zh('modes.altHold'), '自动定高');
  assert.equal(zh('modes.posHold'), '定点悬停');
  assert.equal(zh('modes.rth'), '一键返航');
  assert.equal(zh('tuning.master'), '总灵敏度');
  assert.equal(zh('tuning.leftDeadzone'), '左摇杆死区');
  assert.equal(zh('tuning.curve'), '响应曲线');
});
