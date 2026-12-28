import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { album, idleMotions, motions, frameMs, clipMs, walk, walkAt } from '../src/shared/motions.mts'
import { blendPose, modelSize, petWidth, posterPose, sampleMotion, transitionMs } from '../src/renderer/src/pose.mts'

test('idle clips have separate posters and gestures and settle back on both feet', () => {
  assert.deepEqual(idleMotions, ['walk', 'stretch', 'wash'])
  for (const motion of idleMotions) {
    assert(album.includes(motion))
    const end = sampleMotion(motion, clipMs(motion) - frameMs)
    assert(end.leftFoot.lift < 1 && end.rightFoot.lift < 1)
    assert(end.left[5] > 850 && end.right[5] > 860)
  }
  const stretch = posterPose('stretch')
  assert(stretch.left[5] < 200 && stretch.right[5] < 200 && stretch.st.blink === 1)
  const wash = posterPose('wash')
  assert(wash.grooming === 1 && wash.left[5] < 420 && wash.right[5] > 480)
  const swap = sampleMotion('wash', 50 * frameMs)
  assert(swap.right[5] < 420 && swap.left[5] > 480)
  assert(sampleMotion('wash', 76 * frameMs).st.sparkle > 0.5)
})

test('idle preview sounds last one clip and each landing has a footstep', () => {
  for (const name of idleMotions) {
    const wav = readFileSync(new URL('../src/renderer/public/sounds/' + name + '.wav', import.meta.url))
    const data = wav.indexOf('data')
    const bytesPerMs = wav.readUInt32LE(28) / 1000
    assert(data > 0)
    assert.equal(wav.readUInt32LE(data + 4), clipMs(name) * bytesPerMs)
    if (name !== 'walk') continue
    assert.equal(wav.readUInt16LE(20), 1) // PCM
    assert.equal(wav.readUInt16LE(34), 16)
    for (const start of [walk.lead, motions.walk.frames / 2 + walk.turn / 2]) {
      for (let step = 1; step <= walk.steps; step++) {
        const contact = (start + step * walk.stepFrames) * frameMs
        const offset = data + 8 + contact * bytesPerMs
        let peak = 0
        for (let i = offset; i < offset + frameMs * bytesPerMs; i += 2) {
          peak = Math.max(peak, Math.abs(wav.readInt16LE(i)))
        }
        assert(peak / 32768 > 0.06, 'Missing footstep at ' + contact + ' ms')
      }
    }
  }
})

test('a walk plants alternating feet in desktop coordinates and reverses without drift', () => {
  for (const distance of [-walk.distance, 72]) {
    let previous
    let contacts = 0
    for (let frame = 0; frame < motions.walk.frames; frame++) {
      const { offset, returning } = walkAt(frame)
      const pose = sampleMotion('walk', frame * frameMs, undefined, 0, undefined, { distance })
      const feet = [pose.leftFoot, pose.rightFoot]
      const x = Math.round(distance * offset)
      assert(offset >= 0 && offset <= 1)
      assert(feet.some(f => f.lift < 0.001))
      if (previous) {
        assert(returning ? offset <= previous.offset : offset >= previous.offset)
        feet.forEach((foot, i) => {
          if (foot.lift > 0.001) return
          const last = previous.feet[i]
          if (last.lift > 0.001) contacts++
          else assert(Math.abs(x - previous.x + (foot.x - last.x) * petWidth / modelSize) <= 1, 'Planted foot slid')
        })
      }
      previous = { feet, x, offset }
    }
    assert.equal(contacts, 2 * walk.steps)
    assert.equal(walkAt(motions.walk.frames / 2).offset, 1)
    assert.equal(previous.offset, 0)
  }
})

test('walking keeps the head moving forward and swings each arm opposite its own foot', () => {
  for (const distance of [-walk.distance, 72, -48]) {
    const at = f => sampleMotion('walk', f * frameMs, undefined, 0, undefined, { distance })
    const head = f => distance * walkAt(f).offset + at(f).st.dx * petWidth / modelSize
    for (const start of [walk.lead, motions.walk.frames / 2 + walk.turn / 2]) {
      const direction = Math.sign(distance) * (start === walk.lead ? 1 : -1)
      for (let i = 1; i < walk.steps - 1; i++) {
        const f = start + i * walk.stepFrames
        const contact = at(f)
        const neutral = at(start + walk.steps * walk.stepFrames)
        // The left arm's local coordinates are mirrored by the painter.
        assert((contact.left[4] - neutral.left[4]) * contact.leftFoot.x > 0)
        assert((contact.right[4] - neutral.right[4]) * contact.rightFoot.x < 0)
        for (let j = f; j < f + walk.stepFrames; j++) {
          assert((head(j + 1) - head(j)) * direction > 0, 'Head recoiled during a stride')
        }
      }
    }
    const pivot = at(motions.walk.frames / 2)
    assert(pivot.st.lookX * distance < 0 && pivot.bodyTurn * distance > 0)
    assert(pivot.leftFoot.lift + pivot.rightFoot.lift < 0.001)
  }
})

test('the ruff stays over both shoulders through a turn and fades on interruption', () => {
  const idle = sampleMotion('idle', 0)
  for (const distance of [walk.distance, -walk.distance, 72, -48]) {
    const at = f => sampleMotion('walk', f * frameMs, undefined, 0, undefined, { distance })
    const last = motions.walk.frames - 1
    assert.equal(at(0).ruff, 0)
    assert.equal(at(last).ruff, 0)
    let previous = at(0)
    for (let f = 1; f <= last; f++) {
      const pose = at(f)
      if (f >= walk.lead && f <= last - walk.lead) assert.equal(pose.ruff, 1)
      for (const arm of ['left', 'right']) {
        const [x, y] = pose[arm], [px, py] = previous[arm]
        assert(Math.hypot(x - px, y - py) * petWidth / modelSize < 2, 'Shoulder jumped at frame ' + f)
      }
      previous = pose
    }
    const pivot = at(motions.walk.frames / 2)
    assert.equal(blendPose(pivot, idle, 0.5).ruff, 0.5)
  }
})

test('quiet gestures vary between breaths and loop without lifting either foot', () => {
  const length = clipMs('idle') * 12
  const cycle = Array.from({length: length / frameMs}, (_, i) => sampleMotion('idle', i * frameMs))
  assert.deepEqual(sampleMotion('idle', length), cycle[0])
  const afterWalk = sampleMotion('walk', clipMs('walk') - frameMs)
  const idleOffset = 5 * clipMs('idle')
  assert.deepEqual(sampleMotion('idle', 7600, afterWalk, 0, undefined, { idleOffset }),
    sampleMotion('idle', idleOffset + 7600))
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
