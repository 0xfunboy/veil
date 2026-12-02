import test from 'node:test';
import assert from 'node:assert/strict';
import { createAudioEnvelope } from '../src/audio.mjs';
import { nextNavigationStep } from '../src/navigation.mjs';

test('voice envelope follows real PCM, returns to silence and never routes mic audio by default', () => {
  let level = 0, disconnected = 0;
  const source = { connect() {}, disconnect() { disconnected++; } };
  const analyser = { fftSize: 512, connect() {}, disconnect() {}, getFloatTimeDomainData(array) { for (let i = 0; i < array.length; i++) array[i] = Math.sin(i * .11) * level; } };
  const gain = { gain: { value: 1 }, connect() {}, disconnect() {} };
  const context = { destination: {}, createMediaStreamSource: () => source, createAnalyser: () => analyser, createGain: () => gain };
  const envelope = createAudioEnvelope(context, { getAudioTracks: () => [{}] });
  assert.equal(gain.gain.value, 0, 'analyser-only path must not play the microphone');
  let now = performance.now() + 20;
  assert.equal(envelope.sample(now).phase, 'idle');
  level = .15;
  for (let i = 0; i < 15; i++) envelope.sample(now += 20);
  const speech = envelope.sample(now += 20);
  assert.equal(speech.phase, 'playing'); assert.ok(speech.amplitude > .3 && speech.amplitude <= 1);
  level = .001;
  for (let i = 0; i < 25; i++) envelope.sample(now += 20);
  const silence = envelope.sample(now += 20);
  assert.equal(silence.phase, 'idle'); assert.ok(silence.amplitude < .01);
  envelope.dispose(); envelope.dispose(); assert.equal(disconnected, 1, 'detach is idempotent');
});

test('a far clicked destination becomes bounded server-compatible steps without overshoot', () => {
  const goal = { x: 7.8, z: -7.8 }; let current = { x: -7.8, z: 7.8 }, steps = 0;
  for (; steps < 200; steps++) {
    const next = nextNavigationStep(current, goal, .16);
    if (!next) break;
    const distance = Math.hypot(next.x - current.x, next.z - current.z);
    assert.ok(distance <= .32 + 1e-9);
    assert.ok(distance < .35, 'fits even the server slack when delayed packets arrive together');
    assert.ok(distance <= 8 * .16 + .35, 'within server movement rate budget');
    assert.ok(Math.hypot(goal.x - next.x, goal.z - next.z) < Math.hypot(goal.x - current.x, goal.z - current.z));
    assert.ok(Math.abs(next.x) <= 8 && Math.abs(next.z) <= 8);
    current = next;
  }
  assert.ok(steps > 50 && steps < 200, 'room traversal must be progressive rather than a single teleport');
  assert.ok(Math.hypot(goal.x - current.x, goal.z - current.z) < .025);
  assert.equal(nextNavigationStep(current, goal, .16), null);
  assert.equal(nextNavigationStep(current, { x: NaN, z: 0 }, .16), null);
  assert.equal(nextNavigationStep({ x: 0, z: 0 }, { x: 4, z: 0 }, -1), null);
});
