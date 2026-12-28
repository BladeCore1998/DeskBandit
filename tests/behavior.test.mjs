import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initialState, reactTo, duration, presentation, actionDuration } from '../src/renderer/src/behavior.mts'
import { clipMs, frameMs, isPreview, motions, phaseAt } from '../src/shared/motions.mts'
import { besidePet, defaultPosition, keepOnScreen, size, walkDistance } from '../src/main/position.mts'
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

test('walk towards clear space, respecting the monitor edge and nearby album', () => {
  const area = { x: -1920, y: -50, width: 1920, height: 1040 }
  const right = { ...defaultPosition(area), ...size }
  const left = { ...right, x: area.x }
  const panel = besidePet(right, area, 400, 560)
  assert.equal(walkDistance(right, area), -140)
  assert.equal(walkDistance(left, area), 140)
  assert.equal(walkDistance(right, area, panel), -72)
  assert.equal(walkDistance(left, { ...area, width: size.width + 15 }), 15)
  for (const pet of [left, right]) {
    const end = { x: pet.x + walkDistance(pet, area), y: pet.y }
    assert.deepEqual(keepOnScreen(end, area), end)
  }
})
