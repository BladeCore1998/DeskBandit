import { test } from 'node:test'
import assert from 'node:assert/strict'
import { motions, frameMs, clipMs } from '../src/shared/motions.mts'
import { blendPose, sampleMotion, transitionMs } from '../src/renderer/src/pose.mts'

test('quiet gestures vary between breaths and loop without lifting either foot', () => {
  const length = clipMs('idle') * 12
  const cycle = Array.from({length: length / frameMs}, (_, i) => sampleMotion('idle', i * frameMs))
  assert.deepEqual(sampleMotion('idle', length), cycle[0])
  assert.notEqual(sampleMotion('idle', 4200).st.lookX, sampleMotion('idle', 4200 + clipMs('idle')).st.lookX)
  for (const p of cycle) {
    assert.equal(p.air, 0)
    assert.equal(p.curl, 0)
    assert.equal(p.sw, 0)
    assert(Math.abs(p.st.tilt) <= 3.3)
    assert(Math.abs(p.st.dx) <= 12 && Math.abs(p.st.dy) <= 20)
    assert(Math.abs(p.hip) <= 8 && Math.abs(p.wig) <= 13)
    assert(Math.abs(p.left[5] - 859) <= 32 && Math.abs(p.right[5] - 873) <= 32)
  }
  assert(cycle.some(p => p.st.blink === 1))
  assert(cycle.some(p => p.st.earFlip > 4))
  assert(cycle.some(p => p.st.earFlip < -4))
  assert(cycle.some(p => p.st.chin < -2))
  assert(cycle.some(p => p.left[8] > 0.2))
  assert(cycle.some(p => p.right[8] > 0.2))
})

test('every transition resumes from the visible pose and rejoins the original 25 Hz timeline', () => {
  for (const source of Object.keys(motions)) {
    const from = sampleMotion(source, clipMs(source) * 0.41)
    for (const target of Object.keys(motions)) {
      const ms = transitionMs(from, target)
      assert.equal(ms % frameMs, 0)
      assert.strictEqual(sampleMotion(target, 0, from), from)
      assert.strictEqual(sampleMotion(target, frameMs - 1, from), from)
      assert.deepEqual(sampleMotion(target, ms, from), sampleMotion(target, ms))
      for (let t = frameMs; t < ms; t += frameMs) {
        const p = sampleMotion(target, t, from)
        assert([...p.left, ...p.right, ...Object.values(p.st), ...Object.values(p.noodle)].every(Number.isFinite))
        assert(p.curl >= 0 && p.curl <= 1)
        for (const arm of [p.left, p.right]) {
          assert(Math.hypot(arm[4] - arm[2], arm[5] - arm[3]) > 30)
          assert(arm[9] > 0)
        }
      }
    }
  }
})

test('wrist turns through the nearest angle and can be interrupted midway', () => {
  const rest = sampleMotion('idle', 0)
  const reach = sampleMotion('dance', 0)
  reach.right[6] = 356
  const between = blendPose(rest, reach, 0.5)
  assert(between.right[6] < rest.right[6] && between.right[6] > -4)
  const feed = sampleMotion('snack', 120, between)
  assert(feed.noodle.amount > 0 && feed.noodle.amount < 1)
  assert.strictEqual(sampleMotion('drag', 0, feed), feed)
  const lifted = sampleMotion('drag', 80, feed, 5)
  assert(lifted.air > 0 && lifted.air < 1)
  assert(lifted.noodle.amount < feed.noodle.amount)
  assert.strictEqual(sampleMotion('idle', 0, lifted), lifted)
})

test('nodding folds into sleep and a partial nap can be reversed', () => {
  const nod = sampleMotion('doze', 1880)
  const half = sampleMotion('sleep', 400, nod)
  assert.equal(half.curl, 0.5)
  assert.equal(half.st.blink, 1)
  assert.strictEqual(sampleMotion('greet', 0, half), half)
  assert(sampleMotion('greet', 320, half).curl < half.curl)
  const asleep = sampleMotion('sleep', 800, nod)
  assert.equal(asleep.curl, 1)
  assert.equal(sampleMotion('greet', 640, asleep).curl, 0)
  assert.equal(sampleMotion('dance', 5000, asleep).curl, 0)
})
