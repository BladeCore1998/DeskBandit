import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initialState, reactTo, duration, presentation, actionDuration, idleGesture } from '../src/renderer/src/behavior.mts'
import { clipMs, frameMs, isPreview, motions, phaseAt, travelMotions } from '../src/shared/motions.mts'
import { besidePet, defaultPosition, edgeAt, keepOnScreen, size, walkRoute } from '../src/main/position.mts'
import { isSheet, isPage, sheets } from '../src/shared/shortcuts.mts'

test('shortcut choices preserve the 0.8x tempo and use minutes only for naps', () => {
  assert.deepEqual(sheets.feed.counts.map(n => actionDuration('snack', n)), [1600, 3200, 4800])
  assert.deepEqual(sheets.dance.counts.map(n => actionDuration('dance', n)), [5000, 15000, 30000])
  assert.deepEqual(sheets.sleep.counts.map(n => actionDuration('sleep', n)), [null, 300000, 900000])
  for (const value of ['exit', 'constructor', '__proto__', null, 'settings/other', 1]) {
    assert(!isSheet(value) && !isPage(value))
  }
})

test('shortcut sheets sit beside the pet even at display edges and on negative coordinates', () => {
  const area = { x: -1920, y: -30, width: 1920, height: 1050 }
  const left = { x: area.x, y: area.y, ...size }
  const right = { x: -size.width, y: area.y + area.height - size.height, ...size }
  for (const [width, height] of [[302, 256], [400, 560]]) {
    const a = besidePet(left, area, width, height)
    const b = besidePet(right, area, width, height)
    assert.equal(a.x, left.x + left.width)
    assert.equal(b.x + b.width, right.x)
    assert(a.y >= area.y && b.y + b.height <= area.y + area.height)
  }
})

test('greeting settles, repeated pats rotate replies, feeding interrupts', () => {
  const idle = reactTo(initialState, 'settle')
  assert.equal(idle.pose, 'idle')
  assert.equal(idle.message, '')
  const happy = reactTo(idle, 'pet')
  assert.equal(happy.pose, 'happy')
  assert.equal(reactTo(reactTo(happy, 'pet'), 'pet').pose, 'giggle')
  assert.notEqual(reactTo(happy, 'pet').message, happy.message)
  const snack = reactTo(happy, 'feed')
  assert.equal(snack.pose, 'snack')
  assert.equal(reactTo(snack, 'settle').pose, 'idle')
})

test('sleep persists until an interaction wakes Bandit', () => {
  const sleeping = reactTo(initialState, 'sleep')
  assert.equal(duration[sleeping.pose], null)
  assert.equal(reactTo(sleeping, 'settle'), sleeping)
  assert.equal(reactTo(sleeping, 'pet').pose, 'greet')
  assert.equal(reactTo(sleeping, 'feed').pose, 'snack')
})

test('personality changes local lines without changing offline actions', () => {
  const idle = reactTo(initialState, 'settle')
  const replies = ['playful', 'gentle', 'focused'].map(voice => reactTo(idle, { action: 'feed', voice }))
  assert.deepEqual(replies.map(r => r.pose), ['snack', 'snack', 'snack'])
  assert.equal(new Set(replies.map(r => r.message)).size, 3)
  assert.equal(reactTo({ ...idle, pose: 'sleep' }, { action: 'pet', voice: 'gentle' }).pose, 'greet')
})

test('25 Hz dance retains four 0.8x phrases in 5 s without rounding drift', () => {
  assert.equal(frameMs, 40)
  assert.equal(clipMs('dance'), 5000)
  assert.equal(duration.dance, 5000)
  const poses = Array.from({length: 125}, (_, i) => phaseAt('dance', i * 40))
  assert.equal(new Set(poses).size, 125)
  assert.equal(poses[1], 4 / 125)
  assert.equal(phaseAt('dance', 5000), 0)
  for (const key of Object.keys(motions)) {
    assert.equal(phaseAt(key, clipMs(key)), 0)
    assert.equal(phaseAt(key, 39), 0)
  }
  assert.equal(duration.snack, 1600)
  assert.equal(duration.happy, 1920)
})

test('drag, temporary previews, sleep and local actions take priority over chat feedback', () => {
  const idle = reactTo(initialState, 'settle')
  const dance = reactTo(idle, 'dance')
  const sleep = reactTo(idle, 'sleep')
  assert.equal(presentation(dance, false, undefined, 'thinking', false).motion, 'dance')
  assert.equal(presentation(dance, true, undefined, 'done', false).motion, 'drag')
  assert.equal(presentation(sleep, false, 'dance', 'error', true).motion, 'dance')
  assert.equal(presentation(sleep, false, undefined, 'done', true).motion, 'sleep')
  assert.equal(presentation(reactTo(dance, 'settle'), false, undefined, 'thinking', false).motion, 'think')
  assert.equal(presentation(idle, false, undefined, 'replying', false).motion, 'reply')
  assert.equal(presentation(idle, false, undefined, 'done', true).motion, 'confirm')
  assert.equal(presentation(idle, false, undefined, 'noted', false).motion, 'proud')
  assert.equal(presentation(idle, false, undefined, 'error', false).motion, 'shy')
  assert.equal(isPreview('dance'), true)
  assert.equal(isPreview('idle'), true)
  for (const value of [null, {}, 'toString', 'wake', 'reply', 'feed']) assert.equal(isPreview(value), false)
})

test('snap to the visible work area on a monitor left of primary', () => {
  const area = { x: -1920, y: -50, width: 1920, height: 1040 }
  assert.deepEqual(defaultPosition(area), { x: -size.width - 28, y: 990 - size.height - 8 })
  assert.deepEqual(keepOnScreen({ x: -2300, y: 980 }, area), { x: -1920, y: 990 - size.height })
  assert.deepEqual(keepOnScreen({ x: -910, y: 60 }, area), { x: -910, y: 60 })
  assert.deepEqual(keepOnScreen({ x: -62, y: 980, width: 300, height: 306 }, area), { x: -300, y: 684 })
})

test('disabling wandering preserves the stationary idle gestures', () => {
  const cycle = enabled => Array.from({length: 6}, (_, index) => idleGesture(index, enabled))
  assert.deepEqual(cycle(false), ['stretch', 'wash', 'stretch', 'wash', 'stretch', 'wash'])
  assert.deepEqual(cycle(true), ['diagonal', 'stretch', 'walk', 'wash', 'climb', 'stretch'])
})

test('all eight directions stay within the current work area and land on all four edges', () => {
  const area = { x: -1920, y: -50, width: 1920, height: 1040 }
  const center = { x: -1100, y: 260, ...size }
  const directions = new Set()
  const edges = new Set()
  for (const motion of travelMotions) {
    for (const chance of [0, 0.26, 0.51, 0.76]) {
      const { dx, dy } = walkRoute(center, area, motion, undefined, () => chance)
      assert(dx || dy)
      directions.add([Math.sign(dx), Math.sign(dy)].join(','))
      if (motion === 'diagonal') assert.equal(Math.abs(dx), Math.abs(dy))
      for (const x of [area.x + 80, -size.width - 80]) for (const y of [area.y + 80, 990 - size.height - 80]) {
        const step = walkRoute({x, y, ...size}, area, motion, undefined, () => chance)
        const end = { x: x + step.dx, y: y + step.dy }
        assert.deepEqual(keepOnScreen(end, area), end)
        const edge = edgeAt({ ...end, ...size }, area)
        if (edge) edges.add(edge)
      }
    }
  }
  assert.equal(directions.size, 8)
  assert.deepEqual(edges, new Set(['clingLeft', 'clingRight', 'hang', 'peek']))
  assert.equal(edgeAt(center, area), undefined)
  assert.deepEqual(walkRoute(center, center, 'diagonal'), { dx: 0, dy: 0 })
})

test('the eight album choices always take their selected ray, even near a wall', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 }
  const pet = { x: 870, y: 360, ...size }
  const directions = [
    ['scrambleLeft', -1, -1], ['climbUp', 0, -1], ['scrambleRight', 1, -1],
    ['walkLeft', -1, 0], ['walkRight', 1, 0],
    ['skipLeft', -1, 1], ['stepDown', 0, 1], ['skipRight', 1, 1]
  ]
  for (const [name, x, y] of directions) {
    assert(isPreview(name))
    for (const random of [0, 0.99]) {
      const route = walkRoute(pet, area, name, undefined, () => random)
      assert.deepEqual([Math.sign(route.dx), Math.sign(route.dy)], [x, y])
    }
  }
  assert.deepEqual(walkRoute({ ...pet, x: 0 }, area, 'scrambleLeft'), { dx: 0, dy: 0 })
  assert.deepEqual(walkRoute({ ...pet, y: 24 }, area, 'scrambleRight'), { dx: 24, dy: -24 })
})

test('avoid the album along horizontal, vertical and diagonal routes', () => {
  const area = { x: -1920, y: -50, width: 1920, height: 1040 }
  const right = { ...defaultPosition(area), ...size }
  const left = { ...right, x: area.x }
  const panel = besidePet(right, area, 400, 560)
  assert.equal(walkRoute(right, area, 'walk').dx, -280)
  assert.equal(walkRoute(left, area, 'walk').dx, 280)
  assert.deepEqual(walkRoute(right, area, 'walk', panel), { dx: -72, dy: 0 })
  // Outstretched paws can reach 99 DIPs from the window centre on slopes.
  for (const gait of ['diagonal', 'scrambleLeft', 'skipLeft']) {
    const route = walkRoute(right, area, gait, panel)
    assert(route.dx < 0 && Math.abs(route.dx) === Math.abs(route.dy))
    assert(right.x + route.dx + size.width / 2 - 99 > panel.x + panel.width)
  }
  const above = { ...panel, x: right.x, y: right.y - panel.height - 30 }
  assert.deepEqual(walkRoute(right, area, 'climb', above), { dx: 0, dy: -90 })
  assert.equal(walkRoute(left, { ...area, width: size.width + 15 }, 'walk').dx, 15)
})
