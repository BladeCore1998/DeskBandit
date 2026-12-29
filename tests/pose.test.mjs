import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { album, idleMotions, motions, frameMs, clipMs, walk, walkAt, travelMotions } from '../src/shared/motions.mts'
import { blendPose, modelSize, petWidth, posterPose, sampleMotion, transitionMs } from '../src/renderer/src/pose.mts'

test('idle clips have separate posters and gestures and settle back on both feet', () => {
  assert.equal(new Set(idleMotions).size, idleMotions.length)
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

test('edge rests brace their paws, swing or breathe, then release', () => {
  for (const [motion, side] of [['clingLeft', -1], ['clingRight', 1], ['hang', 0]]) {
    const a = posterPose(motion)
    const b = sampleMotion(motion, 4000)
    assert.equal(a.air, side ? 0 : 1)
    assert.equal(a.cling, side)
    assert.notEqual(a.wig, b.wig)
    if (side) {
      assert(a.st.tilt * side > 20)
      assert(b.st.dy > a.st.dy + 100, 'The head should dip behind the paws before peeking out again')
      assert(b.left[8] > a.left[8] && b.right[8] > a.right[8], 'Both paws tighten their grip')
    } else {
      assert.equal(a.hang, 1)
      assert.notEqual(a.leftFoot.lift, a.rightFoot.lift)
      assert.notEqual(a.tailTip, b.tailTip)
    }
    for (const arm of ['left', 'right']) {
      for (const joint of [4, 5, 6]) assert(Math.abs(a[arm][joint] - b[arm][joint]) < 1e-6)
      assert(a[arm][8] > 0.6)
    }
    const released = sampleMotion(motion, clipMs(motion) - frameMs)
    assert.equal(released.air + Math.abs(released.cling) + released.hang, 0)
  }
  const peek = posterPose('peek')
  assert.equal(peek.peek, 1)
  assert.equal(peek.st.blink, 0)
  assert(sampleMotion('peek', 1240).st.dy > peek.st.dy + 200)
  assert.equal(sampleMotion('peek', clipMs('peek') - frameMs).peek, 0)
})

test('idle preview sounds last one clip and each landing has a footstep', () => {
  for (const motion of [...travelMotions, 'stretch', 'wash']) {
    const name = travelMotions.includes(motion) ? 'walk' : motion
    const wav = readFileSync(new URL('../src/renderer/public/sounds/' + name + '.wav', import.meta.url))
    const data = wav.indexOf('data')
    const bytesPerMs = wav.readUInt32LE(28) / 1000
    assert(data > 0)
    assert.equal(wav.readUInt32LE(data + 4), clipMs(motion) * bytesPerMs)
    if (name !== 'walk') continue
    assert.equal(wav.readUInt16LE(20), 1) // PCM
    assert.equal(wav.readUInt16LE(34), 16)
    for (const start of [walk.lead, motions.walk.frames / 2 + walk.pause / 2]) {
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

test('all gaits plant alternating feet in desktop coordinates and finish at the destination', () => {
  for (const [dx, dy] of [[-walk.distance, 0], [72, 0], [0, -168], [0, 72], [-168, 168], [135, -135]]) {
    const mode = !dy ? 'walk' : !dx ? 'climb' : 'diagonal'
    let previous
    let contacts = 0
    for (let frame = 0; frame < motions.walk.frames; frame++) {
      const { offset, step, airborne } = walkAt(frame)
      const pose = sampleMotion(mode, frame * frameMs, undefined, 0, undefined, { travel: { dx, dy } })
      const feet = [pose.leftFoot, pose.rightFoot]
      const x = Math.round(dx * offset), y = Math.round(dy * offset)
      const raised = airborne > 0 && airborne < 1 ? (step + (dx < 0 ? 0 : 1)) % 2 : -1
      assert(offset >= 0 && offset <= 1)
      if (previous) {
        assert(offset >= previous.offset)
        feet.forEach((foot, i) => {
          if (raised === i) return
          const last = previous.feet[i]
          if (previous.raised === i) contacts++
          else {
            assert(Math.abs(x - previous.x + (foot.x - last.x) * petWidth / modelSize) <= 1, 'Planted foot slid sideways')
            assert(Math.abs(y - previous.y - (foot.lift - last.lift) * petWidth / modelSize) <= 1, 'Planted foot slid vertically')
          }
        })
      }
      previous = { feet, x, y, raised, offset }
    }
    assert.equal(contacts, 2 * walk.steps)
    assert.equal(walkAt(motions.walk.frames / 2).offset, 0.5)
    assert.equal(previous.offset, 1)
    assert.deepEqual([previous.x, previous.y], [dx, dy])
  }
})

function travelFrames(dx, dy, from) {
  const mode = !dy ? 'walk' : !dx ? 'climb' : 'diagonal'
  return Array.from({ length: motions[mode].frames }, (_, i) =>
    sampleMotion(mode, i * frameMs, from, 0, undefined, { travel: { dx, dy } }))
}

test('uphill reaches high, downhill braces low, and both lead with the travelling side', () => {
  for (const direction of [-1, 1]) {
    const lead = direction < 0 ? 'left' : 'right'
    const trail = direction < 0 ? 'right' : 'left'
    const up = travelFrames(direction * 168, -168).slice(21, 39)
    const down = travelFrames(direction * 168, 168).slice(21, 39)
    assert(up.every(p => p.st.lookY < 0 && p.st.lookX * direction > 0))
    assert(down.every(p => p.st.lookY > 0 && p.st.lookX * direction > 0))
    assert(up.some(p => p[lead][5] < 360 && p[lead][4] > 400), 'Reach above the cheek')
    assert(down.every(p => p[lead][5] > 600 && p[trail][4] > 350), 'Open the trailing arm to balance')
  }
  const climb = travelFrames(0, -168).slice(21, 39)
  const descend = travelFrames(0, 168).slice(21, 39)
  for (const paw of ['left', 'right']) {
    assert(climb.some(p => p[paw][5] < 260) && climb.some(p => p[paw][8] > 0.7))
    assert(descend.every(p => p[paw][5] > 580), 'Look and feel for the next foothold below')
  }
})

test('eight directions maintain limb proportions and smooth wrists through launch, pause and release', () => {
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) {
    if (!x && !y) continue
    for (const length of [60, y ? walk.climbDistance : walk.distance]) {
      const frames = travelFrames(x * length, y * length, sampleMotion('idle', 0))
      frames.forEach((pose, i) => {
        for (const key of ['left', 'right']) {
          const [sx, sy, ex, ey, wx, wy] = pose[key]
          const upper = Math.hypot(ex - sx, ey - sy)
          const lower = Math.hypot(wx - ex, wy - ey)
          const label = `${x},${y} frame ${i} ${key}`
          assert(upper >= 130 && upper <= 210 && lower >= 82 && lower <= 185, 'Distorted limb at ' + label)
          if (!i) continue
          const last = frames[i - 1][key]
          const jump = Math.hypot(wx - last[4], wy - last[5]) * petWidth / modelSize
          assert(jump < 10, `Wrist jumped ${jump} at ${label}`)
        }
      })
    }
  }
})

test('chosen direction, album poster and automatic travel use the same action, including at a blocked edge', () => {
  for (const [name, x, y] of [
    ['scrambleLeft', -1, -1], ['climbUp', 0, -1], ['scrambleRight', 1, -1],
    ['walkLeft', -1, 0], ['walkRight', 1, 0],
    ['skipLeft', -1, 1], ['stepDown', 0, 1], ['skipRight', 1, 1]
  ]) {
    const length = y ? walk.climbDistance : walk.distance
    const frames = travelFrames(x * length, y * length)
    const poster = posterPose(name)
    assert.equal(Math.sign(poster.st.lookX) || 0, x)
    if (y) assert.equal(Math.sign(poster.st.lookY), y)
    for (const i of [21, 25, 30, 91, 128]) {
      const expected = { ...frames[i], mode: name }
      assert.deepEqual(sampleMotion(name, i * frameMs), expected)
      assert.deepEqual(sampleMotion(name, i * frameMs, undefined, 0, undefined, { travel: { dx: 0, dy: 0 } }), expected)
      assert.equal(expected.tailTurn, x > 0 ? 1 : 0)
    }
  }
})

test('walking keeps the head moving forward and swings each arm opposite its own foot', () => {
  for (const distance of [-walk.distance, 72, -48]) {
    const at = f => sampleMotion('walk', f * frameMs, undefined, 0, undefined, { travel: { dx: distance, dy: 0 } })
    const head = f => distance * walkAt(f).offset + at(f).st.dx * petWidth / modelSize
    for (const start of [walk.lead, motions.walk.frames / 2 + walk.pause / 2]) {
      const direction = Math.sign(distance)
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
    assert(pivot.st.lookX * distance > 0 && pivot.bodyTurn * distance > 0)
    assert(pivot.leftFoot.lift + pivot.rightFoot.lift < 0.001)
  }
})

test('the ruff stays over both shoulders through a turn and fades on interruption', () => {
  const idle = sampleMotion('idle', 0)
  for (const distance of [walk.distance, -walk.distance, 72, -48]) {
    const at = f => sampleMotion('walk', f * frameMs, undefined, 0, undefined, { travel: { dx: distance, dy: 0 } })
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
