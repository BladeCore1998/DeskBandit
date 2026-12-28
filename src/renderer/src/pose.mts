import { clipMs, frameMs, motions, phaseAt, walk, walkAt, type Motion } from '../../shared/motions.mts'

export const modelSize = 1664
export const petWidth = 244

const neutralFace = {
  tilt: 0, turn: 0, dx: 0, dy: 0, brow: 0, ears: 0, earFlip: 0, blink: 0, happy: 0,
  lookX: 0, lookY: 0, smile: 1, mouth: 0, cheek: 0, smug: 0, crumb: 0, chin: 0, worry: 0, sparkle: 0
}
type Expression = typeof neutralFace
const planted = () => ({ x: 0, lift: 0, pitch: 0 })
type Foot = ReturnType<typeof planted>
// Shoulder, elbow, wrist, paw rotation in degrees, finger spread, grip and scale.
type Arm = [number, number, number, number, number, number, number, number, number, number]
function jointValues([x, y, ex, ey, wx, wy, angle, spread = 0, grip = 0, scale = 1]: number[]): Arm {
  return [x, y, ex, ey, wx, wy, angle, spread, grip, scale]
}

const lerp = (x: number, y: number, k: number) => x + (y - x) * k
const cl = (x: number) => Math.min(1, Math.max(0, x))
function ease(x: number) {
  const t = cl(x)
  return t * t * (3 - 2 * t)
}

// All channels are absolute, so we can resume from any partially completed gesture.
export function poseAt(mode: Motion, t: number, dragLean = 0, elapsedMs = t * clipMs(mode), distance = -walk.distance) {
  const { sin, cos, max } = Math, τ = Math.PI * 2, a = τ * t, s = sin(a), b = 1 - cos(a)
  const step = (x: number, y: number, v = t) => ease((v - x) / (y - x)),
    beat = (i: number, j: number, k: number, l: number, v = t) => step(i, j, v) * step(l, k, v)
  const st: Expression = {
    ...neutralFace,
    dy: -6 * b,
    tilt: sin(a) * 1.3,
    earFlip: beat(0.38, 0.44, 0.45, 0.54) * -8,
    blink: beat(0.66, 0.69, 0.699, 0.73)
  }
  const rest = (d: number) => [179, 576 - 5 * b, 248, 729 - 4 * b, 195, 866 + d * 7 - 6 * b, 18 + 3 * s]
  let hip = 0,
    arms = rest,
    leftFoot = planted(),
    rightFoot = planted(),
    bodyTurn = 0,
    ruff = 0,
    grooming = 0,
    wig = -3 * b,
    lean = 0,
    dip = -4 * b,
    sw = 0,
    air = 0,
    noodle = { y: 790, ang: 0, nick: 0, amount: 0 },
    secondHeart = 0

  // Shape-preserving controls for the two forelimbs in screen space.
  // Positions are relative to the shoulder plane. Staggered joints keep the palms loose.
  function mix(x: number[], y: number[], k: number) {
    const end = jointValues(y)
    return jointValues(x).map((v, i) => lerp(v, end[i], k))
  }
  function cycle(keys: number[][], u: number) {
    u = (((u % 1) + 1) % 1) * keys.length
    const i = Math.floor(u),
      q = u - i,
      h = q * q,
      j = (k: number) => keys[(k + keys.length) % keys.length]
    return j(i).map(
      (v, o) =>
        0.5 *
        (2 * v +
          (-j(i - 1)[o] + j(i + 1)[o]) * q +
          (2 * j(i - 1)[o] - 5 * v + 4 * j(i + 1)[o] - j(i + 2)[o]) * h +
          (-j(i - 1)[o] + 3 * v - 3 * j(i + 1)[o] + j(i + 2)[o]) * h * q)
    )
  }

  if (mode === 'idle') {
    // Twelve breaths form a longer, seamless score. Gaze leads the head and
    // weight shifts stop at the hips, leaving both feet planted on the desk.
    const sec = (elapsedMs % (12 * clipMs('idle'))) / 1000
    const hold = (start: number, rise: number, wait: number, fall: number) =>
      beat(start, start + rise, start + rise + wait, start + rise + wait + fall, sec)
    const blink = (at: number) => hold(at, 0.08, 0.04, 0.12)
    st.blink = max(...[2.2, 6.68, 11.08, 11.44, 16.56, 19.88, 25.6, 31.44, 35.72,
      40.24, 43.76, 44.12, 49.96].map(blink))
    const ear = (at: number) => -7 * hold(at, 0.12, 0.04, 0.24) + 2 * hold(at + 0.23, 0.16, 0, 0.24)
    st.earFlip = ear(1.04) + ear(14.7) + ear(27.28) + ear(28.05) + ear(42.16)
    const leftEar = ear(8.92) + ear(22.64) + ear(37.16) + ear(48.68)
    st.ears = 0.8 * leftEar
    st.earFlip -= 0.8 * leftEar

    const glance = (delay: number) => hold(3.56 + delay, 0.32, 0.7, 0.6) -
      hold(17.88 + delay, 0.4, 0.83, 0.62) - hold(32.74 + delay, 0.36, 0.55, 0.48) +
      hold(46.18 + delay, 0.44, 0.92, 0.64)
    const turn = glance(0.18)
    const sniff = (at: number) => hold(at, 0.2, 0.04, 0.21) + 0.65 * hold(at + 0.42, 0.18, 0, 0.3)
    const nose = sniff(7.76) + sniff(29.74) + sniff(51.48)
    const relax = hold(12.24, 0.7, 0.58, 1.08) - hold(24.12, 0.78, 0.62, 0.92) +
      hold(38.12, 0.66, 0.74, 0.98)
    const flick = hold(5.82, 0.5, 0.14, 0.74) + hold(21.56, 0.45, 0.18, 0.68) +
      hold(35.1, 0.48, 0.16, 0.66) + hold(49.2, 0.54, 0.18, 0.82)
    st.lookX = 7 * glance(0)
    st.lookY = -3 * Math.abs(turn) - 3 * nose
    st.brow = 3.5 * Math.abs(turn) + 2 * nose
    st.tilt = 0.6 * s + 2.6 * turn - 1.25 * relax
    st.dx = 11 * turn + 7 * relax
    st.dy = -5 * b - 9 * nose + 3.5 * Math.abs(relax)
    st.chin = -3 * nose
    hip = 8 * relax
    lean = 0.72 * relax
    dip = -3.6 * b + 4 * Math.abs(relax)
    wig = -2 * (1 - cos(a - 0.48)) - 8 * flick + 3 * relax
    arms = d => {
      const paw = Math.max(0, d * relax)
      const breath = 1 - cos(a - 0.24)
      return [179 + d * hip, 576 - 5 * b, 248 + d * hip + 5 * paw, 729 - 4 * breath - 9 * paw,
        195 + d * hip - 12 * paw, 866 + d * 7 - 5 * breath - 21 * paw, 18 + 1.8 * s + 6 * paw, 0, 0.23 * paw]
    }
  }

  if (mode === 'walk') {
    const frame = t * motions.walk.frames
    const { returning, step: index, phase, airborne, swing, center } = walkAt(frame)
    const first = Math.sign(distance) || -1
    const direction = returning ? -first : first
    const side = index % 2 ? -direction : direction
    const stride = Math.abs(distance) * modelSize / (petWidth * (walk.steps - 1))
    const pace = Math.sqrt(cl(Math.abs(distance) / walk.distance))
    const lift = sin(Math.PI * airborne) ** 2
    // Narrow the stance on the first two landings and reopen it on the last
    // two. Each foot holds its own ground position until it lifts again.
    const footprint = (at: number, foot: number) => {
      const inset = ease(Math.min(at, walk.steps - 1 - at)) * 0.22
      return (direction * (at - center) - foot * inset) * stride
    }
    const moving = {
      x: footprint(swing, side),
      lift: 54 * pace * lift,
      pitch: direction * 16 * pace * sin(τ * airborne) * lift
    }
    const support = { ...planted(), x: footprint(index, -side) }
    leftFoot = side < 0 ? moving : support
    rightFoot = side > 0 ? moving : support

    const mid = motions.walk.frames / 2
    // Look first, then pivot the shoulders while both feet are down.
    const face = (lead: number) => first * (beat(4, walk.lead, mid - 7, mid + 5, frame + lead) -
      beat(mid - 7, mid + 5, motions.walk.frames - walk.lead - 2, motions.walk.frames - 3, frame + lead))
    const turn = face(0)
    bodyTurn = face(-2)
    // Keep the ruff over the shoulders through the front-facing pivot.
    ruff = beat(0, walk.lead, motions.walk.frames - walk.lead, motions.walk.frames - 1, frame)
    const travel = index + phase
    const weight = -side * sin(Math.PI * phase) * pace
    const momentum = pace * beat(0, 0.65, walk.steps - 0.65, walk.steps, travel)
    // Ease the first and last half-strides to neutral. The wrists and tail
    // trail the shoulders, and the head absorbs most of the vertical bounce.
    const swingAt = (lag: number) => {
      const u = travel - lag * momentum
      if (u < 1) return -ease(u)
      if (u > walk.steps - 1) return -ease(walk.steps - u)
      return cos(Math.PI * u)
    }
    const rise = (lag: number) => momentum * sin(Math.PI * (phase - lag)) ** 2
    hip = 12 * weight
    lean = 2.3 * bodyTurn - 0.55 * weight
    dip = 6 * momentum - 21 * rise(0.06)
    wig = -8 * Math.abs(bodyTurn) + 8 * momentum * swingAt(0.22) - 3 * rise(0.17)
    st.turn = turn
    st.dx = 40 * turn + 6 * weight
    st.dy = 4 * momentum - 14 * rise(0.11) - 4 * b
    st.tilt = 2.4 * turn - 0.85 * weight
    st.lookX = 10 * face(4)
    st.lookY = -3 * Math.abs(turn)
    st.ears = 3 * rise(0.19) - 3 * Math.abs(turn)
    st.earFlip = -11 * beat(mid - 5, mid - 2, mid, mid + 5, frame)
    st.blink = max(beat(0.22, 0.232, 0.24, 0.26), beat(0.46, 0.475, 0.48, 0.5), beat(0.83, 0.842, 0.85, 0.87))
    st.brow = 8 * beat(0.45, 0.49, 0.53, 0.58)
    // Arm coordinates are already mirrored. A shared local swing gives
    // opposite screen-space arcs, each countering the foot on its own side.
    const elbow = pace * swingAt(0.035)
    const wrist = pace * swingAt(0.095)
    arms = d => {
      const far = d * Math.sign(bodyTurn)
      const forward = far * wrist
      return mix(rest(d), [189 + 32 * far + d * hip, 574 + dip - 5 * far,
        232 + 44 * far + 37 * elbow + d * hip, 726 + dip - 11 * far * elbow,
        208 + 68 * far + 88 * wrist + d * hip, 853 + dip - 38 * forward - 30 * wrist ** 2,
        12 - 29 * pace * swingAt(0.14), 0, 0.17 + 0.1 * forward, 1 - 0.055 * far],
        Math.abs(bodyTurn))
    }
  }

  if (mode === 'stretch') {
    // Curl in, fan the palms out and up, hold the stretch, then exhale.
    const tuck = beat(0.01, 0.145, 0.17, 0.32)
    const extension = beat(0.15, 0.39, 0.61, 0.84)
    const arc = sin(τ * (t - 0.26) * 1.7) * extension
    const sigh = beat(0.65, 0.81, 0.84, 0.99)
    hip = -13 * arc
    lean = 4.6 * arc
    dip = 28 * tuck - 39 * extension + 17 * sigh
    wig = 6 * tuck - 24 * extension + 8 * arc + 5 * sigh
    st.dy = 37 * tuck - 45 * extension + 21 * sigh
    st.dx = 37 * arc
    st.tilt = 8 * arc - 6 * sigh
    st.chin = -11 * extension + 6 * tuck
    st.lookY = -10 * extension + 5 * tuck
    st.ears = 12 * tuck - 7 * extension + 15 * sigh
    st.earFlip = -10 * beat(0.79, 0.83, 0.85, 0.93)
    st.blink = max(0.55 * tuck, beat(0.23, 0.32, 0.69, 0.82))
    st.happy = extension
    st.mouth = 0.82 * beat(0.21, 0.36, 0.51, 0.68) + 0.22 * sigh
    st.cheek = 0.56 * extension
    arms = d => {
      const u = t + 0.018 * d
      const open = beat(0.13, 0.27, 0.75, 0.92, u)
      const up = beat(0.245, 0.42, 0.60, 0.78, u)
      const fold = mix(rest(d), [166, 589, 237, 748, 97, 690, 124, 0, 0.6], beat(0.01, 0.13, 0.28, 0.5, u))
      const wide = reach(jointValues(fold), jointValues([181, 546, 375, 565, 537, 521, -99, 0.55]), open)
      return reach(wide, [174 + 28 * d * arc, 449, 325 + 32 * d * arc, 301, 388 + 36 * d * arc,
        139 + 26 * d * arc, -162 + 8 * d * arc, 1, 0, 1.03], up)
    }
  }

  if (mode === 'wash') {
    // Warm the paws, wipe one cheek twice, swap sides, then sniff.
    const rub = beat(0.01, 0.15, 0.22, 0.34)
    const clean = beat(0.18, 0.32, 0.71, 0.88)
    grooming = beat(0.16, 0.23, 0.79, 0.87)
    const wipe = (at: number) => beat(at, at + 0.067, at + 0.08, at + 0.156) +
      0.86 * beat(at + 0.141, at + 0.2, at + 0.21, at + 0.28)
    const left = wipe(0.211), right = wipe(0.49)
    const press = left + right
    const turn = beat(0.18, 0.3, 0.416, 0.57) - beat(0.416, 0.57, 0.695, 0.865)
    const sniff = beat(0.805, 0.866, 0.879, 0.96)
    st.tilt = -10 * turn + 3 * (left - right)
    st.dx = -26 * turn
    st.dy = 34 * rub + 24 * clean - 21 * press - 22 * sniff
    st.chin = -6 * sniff
    st.ears = 6 * clean + 7 * press
    st.earFlip = -13 * sniff
    st.lookY = 10 * rub - 4 * sniff
    st.blink = max(beat(0.228, 0.28, 0.44, 0.51), beat(0.52, 0.566, 0.72, 0.796))
    st.happy = clean
    st.smile = 1 + 0.25 * clean
    st.cheek = 0.72 * clean
    st.sparkle = 0.78 * beat(0.76, 0.83, 0.87, 0.96)
    wig = -11 * clean - 9 * turn + 4 * sin(3 * a)
    dip = 18 * rub + 12 * clean - 14 * press
    hip = 11 * turn
    lean = -3 * turn
    arms = d => {
      const scrub = d < 0 ? left : right
      const ready = mix(rest(d), [176, 567, 242, 738, 48, 623 + d * 27 * sin(9 * a), 167, 0, 0.2], rub)
      const cheek = [169, 553, 262 + 26 * scrub, 638 - 87 * scrub,
        95 + 90 * scrub + d * st.dx, 514 - 163 * scrub, 144 + 13 * scrub, 0, 0.24]
      return mix(ready, cheek, clean)
    }
  }

  // Quiet poses from the first six model-sheet expressions, plus greeting and speech.
  if (mode === 'greet') {
    const hello = beat(0.005, 0.064, 0.222, 0.312),
      wave = sin(a * 12) * hello
    st.tilt = -7 * hello + 2 * s
    st.brow = 11 * hello
    st.ears = 3 * wave
    st.lookY = -3 * hello
    st.mouth = hello * (0.38 + 0.36 * sin(a * 10))
    st.cheek = 0.35 * hello
    st.smile = 1 + 0.23 * hello
    st.blink = max(beat(0.34, 0.36, 0.369, 0.4), beat(0.843, 0.86, 0.867, 0.89))
    dip = -14 * hello
    wig = 8 * sin(a * 5) * hello
    arms = (d) =>
      d < 0 ? rest(d) : mix(rest(d), [179, 547, 350, 633, 393 + 52 * wave, 425, 194 - 29 * wave, 1], hello)
  }
  if (mode === 'rub') {
    const slide = sin(5 * a),
      lift = cos(5 * a)
    st.tilt = -5 + 1.7 * lift
    st.dy = 14 + 8 * cos(a * 10)
    st.smug = 0.88
    st.lookY = 6
    st.smile = 1.24
    wig = -7 + 8 * sin(3 * a)
    dip = 9 + 6 * lift
    arms = (d) => [
      182,
      563,
      241 + 8 * d * slide,
      715 + d * 17 * slide,
      46 + d * 10 * lift,
      633 + d * 44 * slide,
      174 + 9 * d,
      0,
      0.15,
      0.96
    ]
  }
  if (mode === 'think') {
    const focus = beat(0.14, 0.32, 0.68, 0.89)
    st.tilt = 7 + 5 * focus
    st.dx = 16 + 11 * focus
    st.smug = -0.61
    st.brow = 6
    st.lookX = 8 - 5 * focus
    st.lookY = -10
    st.smile = -0.6
    st.blink = beat(0.69, 0.735, 0.742, 0.786)
    st.earFlip = -13 * beat(0.22, 0.28, 0.306, 0.365)
    arms = (d) =>
      d > 0 ? [179, 572, 195, 718, 91, 527 - 6 * b, 146 + 6 * s, 0, 0.11] : [183, 580, 228, 797, -56, 746, 97, 0, 0.27]
  }
  if (mode === 'giggle') {
    const gig = beat(0.02, 0.17, 0.7, 0.96),
      bounce = gig * sin(a * 5)
    st.blink = beat(0.07, 0.19, 0.76, 0.92)
    st.happy = 1
    st.cheek = gig
    st.mouth = 0.22 + gig * 0.45 + bounce * 0.25
    st.tilt = -10 * gig + 2 * bounce
    st.dx = -24 * gig
    st.dy = 12 * bounce
    st.ears = 5 * bounce
    wig = -8 + 8 * sin(3 * a)
    dip = 12 * bounce - 10 * gig
    arms = (d) =>
      d < 0
        ? mix(rest(d), [177, 545, 270, 666, 139, 485 + 11 * bounce, 143, 0, 0.1], gig)
        : mix(rest(d), [175, 574, 242, 791, 76, 857, 74, 0, 0.2], gig)
  }
  if (mode === 'surprise') {
    // A tiny crouch before the ears spring up. Hands catch up a beat later.
    const crouch = beat(0, 0.09, 0.11, 0.21)
    const pop = beat(0.09, 0.21, 0.25, 0.38)
    const wide = beat(0.09, 0.22, 0.52, 0.79)
    const grin = beat(0.47, 0.61, 0.74, 0.96)
    st.dy = 21 * crouch - 38 * pop - 17 * wide + 9 * grin
    st.tilt = 4 * crouch - 6 * wide + 8 * grin
    st.ears = 12 * crouch - 14 * wide + 6 * grin
    st.earFlip = 11 * beat(0.27, 0.32, 0.34, 0.42)
    st.brow = 20 * wide
    st.smile = 1 - wide + 0.36 * grin
    st.mouth = 0.94 * wide + 0.37 * grin
    st.lookY = -7 * wide
    st.blink = max(crouch, beat(0.55, 0.6, 0.65, 0.71))
    st.happy = grin
    st.cheek = 0.54 * grin
    st.sparkle = wide * (0.9 + 0.14 * sin(4 * a))
    wig = -18 * wide + 7 * sin(3 * a) * grin
    dip = 21 * crouch - 28 * pop - 13 * wide
    arms = d => {
      const lift = beat(0.10, 0.27, 0.64, 0.94, t + 0.022 * d)
      return mix(rest(d), [178, 542, 328, 636, 296 + 33 * pop, 442 - 43 * pop + 20 * grin,
        159 + 14 * pop, 0.85 - 0.72 * grin, 0, 1.06], lift)
    }
  }
  if (mode === 'hug') {
    const open = beat(0.02, 0.21, 0.28, 0.5)
    const squeeze = beat(0.27, 0.47, 0.76, 0.97)
    const rock = sin(2 * a + 0.65) * squeeze
    st.tilt = 6 * open - 13 * squeeze + 3 * rock
    st.dx = -22 * squeeze + 8 * rock
    st.dy = -12 * open + 25 * squeeze + 5 * rock
    st.ears = 13 * squeeze
    st.brow = 7 * open
    st.blink = beat(0.32, 0.44, 0.73, 0.86)
    st.happy = squeeze
    st.cheek = 0.85 * squeeze
    st.smile = 1 + 0.29 * squeeze
    wig = -8 * open + 7 * rock
    lean = 1.9 * rock
    dip = -8 * open + 14 * squeeze
    arms = d => {
      const reach = mix(rest(d), [181, 558, 346, 595, 477, 485, 222, 0.85, 0, 1.1], open)
      return mix(reach, [166, 562, 182, 699 + 35 * d, -79, 644 + 60 * d + 8 * rock,
        101 - 7 * d, 0, 0.25], squeeze)
    }
    secondHeart = beat(0.37, 0.49, 0.75, 0.94) * (1.24 + 0.12 * sin(4 * a))
  }
  if (mode === 'shy') {
    const glance = beat(0.44, 0.51, 0.76, 0.8)
    st.tilt = 5 * s
    st.dy = 32 + 8 * b
    st.brow = 3
    st.worry = 0.92
    st.ears = 16
    st.lookX = -11 + 20 * glance
    st.lookY = 4
    st.smile = -0.7
    st.cheek = 0.7
    st.blink = beat(0.37, 0.409, 0.444, 0.491)
    arms = (d) => [163, 565, 217, 764, 85, 873 + 7 * sin(a * 4) * d, 43 + 4 * sin(a * 4), 0, 0.22]
  }
  if (mode === 'doze') {
    const nod = beat(0.035, 0.444, 0.727, 0.888),
      startle = beat(0.75, 0.87, 0.89, 0.99)
    st.dy = 63 * nod - 14 * startle
    st.tilt = 14 * nod - 4 * startle
    st.ears = 17 * nod
    st.brow = 6 * startle
    st.blink = beat(0, 0.26, 0.75, 0.861)
    st.mouth = 0.48 * nod
    st.smile = 1 - nod
    st.chin = 10 * nod
    dip = 31 * nod
    arms = () => [179, 576 + 12 * nod, 242, 741 + 11 * nod, 198, 875 + 19 * nod, 18 - 12 * nod]
  }
  if (mode === 'reply') {
    const talk = 0.5 + 0.5 * sin(a * 6)
    st.tilt = 4 * s
    st.brow = 6 * beat(0.2, 0.32, 0.53, 0.66)
    st.mouth = (0.2 + 0.7 * talk) * (1 - beat(0.6, 0.68, 0.755, 0.83))
    st.dy = 5 * sin(a * 3)
    wig = -4 + 8 * sin(2 * a)
    arms = (d) => (d < 0 ? rest(d) : [177, 585, 273, 746, 292 + 46 * s, 604 + 27 * cos(a * 2), 209 + 17 * s, 0, 0.16])
  }

  if (mode === 'dance') {
    // Three sweeps per phrase. Accent the last pair of hits and lag the ears behind the shoulders.
    const f = t * 25,
      hit = f < 16 ? f / 8 : 2 + (f - 16) / 9
    const phi = τ * hit
    const wow = beat(0.535, 0.64, 0.86, 0.975)
    const turn = cos(phi - 0.48),
      trail = cos(phi - 1.02)
    const pulse = cos(2 * phi - 0.7)
    const sweep = 1 + 0.085 * sin(a + 0.48) + 0.12 * wow
    const pitch = cl(0.5 + 0.5 * cos(2 * phi))
    lean = -7.8 * turn
    hip = 21 * cos(phi - 0.04)
    dip = 6 - 20 * pulse
    wig = -15 - 19 * sin(phi - 0.48) - 4 * cos(a)
    Object.assign(st, {
      tilt: -11.6 * trail + 2.8 * sin(a),
      dx: -53 * turn - 14 * trail,
      dy: 8 - 24 * cos(2 * phi - 1.18) - 7 * wow,
      chin: -7 - 5 * pitch,
      ears: 4.5 - 6 * cos(2 * phi - 2.18),
      earFlip: 9 * cos(phi - 1.52),
      lookX: 3.5 * trail,
      lookY: -6 + 1.8 * sin(a),
      blink: 0.3 + 0.055 * cos(a) - 0.29 * wow,
      smile: -0.13,
      mouth: 0,
      brow: -2 + 16 * wow,
      smug: 0.35 * (1 - wow),
      worry: -0.14
    })
    // Both arms sweep out together, then return close to the chest.
    const right = [
      [176, 470, 325, 328, 469, 177, 225, 1],
      [176, 493, 366, 379, 554, 305, 258, 0.92],
      [179, 559, 372, 595, 528, 670, 296, 0.79],
      [186, 574, 263, 745, 275, 913, 353, 0],
      [171, 582, 213, 765, 109, 900, 392, 0],
      [164, 583, 240, 754, 131, 794, 432, 0],
      [165, 571, 273, 690, 178, 623, 490, 0.07],
      [174, 514, 324, 513, 326, 347, 544, 0.45]
    ]
    const left = [
      [161, 588, 209, 744, 104, 882, 36, 0],
      [170, 561, 270, 718, 286, 857, 8, 0],
      [173, 526, 357, 520, 482, 464, -76, 0.72],
      [172, 482, 340, 413, 488, 302, -132, 1],
      [174, 470, 309, 325, 427, 164, -157, 1],
      [173, 513, 310, 429, 352, 312, -126, 0.7],
      [165, 550, 271, 619, 230, 625, -46, 0.1],
      [165, 588, 227, 699, 170, 781, 21, 0]
    ]
    arms = (d) => {
      const keys = d > 0 ? right : left
      const q = cycle(keys, hit)
      const local = (hit % 1) * 8
      const up = cl((560 - q[5]) / 350)
      // A palm flipping out on the downstroke rotates through the 360° seam.
      if (d > 0) {
        const i = Math.floor(local),
          r = local - i
        const ang = (j: number) => right[(j + 8) % 8][6] + (j < 0 ? -360 : j > 7 ? 360 : 0)
        const p = ang(i),
          v = ang(i + 1)
        q[6] = lerp(p, v, r) + r * (1 - r) * 0.5 * ((1 - r) * (2 * p - ang(i - 1) - v) - r * (ang(i + 2) - 2 * v + p))
      }
      const shift = d * (-50 * turn + hip)
      q[0] += shift
      q[1] += dip * 0.7
      q[2] += shift * 0.72 + up * (sweep - 1) * 95
      q[3] += dip * 0.45 - 18 * up * wow
      q[4] += shift * 0.44 + up * (sweep - 1) * 212
      q[5] += 15 * (1 - up) - up * (sweep - 1) * 185
      q[6] += d * 12 * sin(phi * 2 - 1.45)
      q[7] = cl(q[7])
      q[8] = 0
      q[9] = 0.98
      return q
    }
  }
  if (mode === 'happy') {
    const lift = beat(0.105, 0.235, 0.38, 0.67),
      n = beat(0.212, 0.39, 0.595, 0.866),
      n2 = beat(0.48, 0.58, 0.6, 0.69),
      bl = beat(0.216, 0.29, 0.737, 0.845)
    Object.assign(st, {
      lookY: -10 * lift,
      dy: -10 * b - 16 * lift - 16 * n2,
      dx: -26 * n,
      tilt: -20 * n + 4 * n2,
      blink: bl,
      happy: n,
      cheek: n * 0.82,
      ears: 17 * n,
      earFlip: -9 * n2,
      brow: 10 * lift,
      smile: 1 + 0.42 * n
    })
    dip = -6 * b - 14 * n
    wig = -7 * n + 4 * sin(a * 2.0)
    arms = (d) => mix(rest(d), [174, 545, 238, 670, 221, 816, 9], n)
    secondHeart = beat(0.326, 0.467, 0.594, 0.81) * (1.08 + 0.15 * sin(a * 3 + 0.4))
  }
  if (mode === 'drag') {
    air = 1
    sw = 11 * sin(a - 0.25) + dragLean
    wig = 25 * sin(a - 1.33)
    Object.assign(st, {
      tilt: -sw * 0.68,
      dx: 0,
      dy: 2 * sin(a * 2),
      lookY: -2,
      lookX: -4 * s,
      blink: beat(0.63, 0.69, 0.718, 0.785),
      smile: 0,
      mouth: 1,
      brow: 18,
      ears: -4 * cos(a)
    })
    arms = (d) => [
      158,
      568,
      181 - d * 24 * sin(a - 0.4),
      716,
      135 - d * 63 * sin(a - 1.12),
      887 + 12 * d * sin(a),
      6 + 9 * sin(a - 1.54) * d
    ]
  }
  if (mode === 'proud') {
    const h = beat(0.05, 0.26, 0.77, 0.96),
      j = beat(0.215, 0.409, 0.701, 0.89),
      bl = beat(0.493, 0.567, 0.67, 0.763)
    st.blink = 0.4 * j + 0.6 * bl
    st.happy = bl
    st.smug = h
    st.smile = 1
    st.lookX = 6 * j
    st.lookY = -3 * j
    st.chin = -8 * j
    st.tilt = -10 * j
    st.dy = 19 * h - 44 * j + 6 * sin(2 * a)
    st.ears = -5 * j
    wig = -9 * j - 4 * b
    dip = -13 * j
    arms = (d) => mix(rest(d), [176, 558 - 18 * j, 365 + 5 * d, 683 - 14 * j, 275, 803 - 19 * j, 55, 0.01, 0.72], h)
  }
  if (mode === 'confirm') {
    const h = beat(0.42, 0.61, 0.719, 0.894)
    Object.assign(st, {
      tilt: -11 * h - 1.4 * s,
      dx: -17 * h,
      dy: -6 * b,
      worry: 1,
      brow: 4 + 4 * h,
      smile: -1,
      lookY: -11,
      lookX: 2.5 * s,
      blink: beat(0.247, 0.272, 0.284, 0.311),
      ears: 3 * s,
      earFlip: -9 * beat(0.78, 0.818, 0.828, 0.9)
    })
    wig = -2 * b
    arms = () => [170, 556 - 7 * b, 188, 756 - 9 * b, 51, 631 - 10 * b, 170, 0, 0, 0.96]
  }

  if (mode === 'snack') {
    const reach = beat(0.12, 0.309, 0.411, 0.62),
      up = beat(0.07, 0.345, 0.462, 0.81),
      crunch = beat(0.3, 0.365, 0.398, 0.466),
      chew = beat(0.435, 0.51, 0.707, 0.793) * (1 + sin(τ * (t * 4.9))) * 0.5
    const nick = beat(0.34, 0.385, 0.77, 0.97)
    st.dx = 2 * s
    st.tilt = -1.8 + sin(a * 2) * 2.3
    st.lookY = 10 - 2 * up
    st.lookX = 0
    st.crumb = beat(0.403, 0.45, 0.755, 0.84)
    st.dy = 6 + crunch * 20 + chew * 8 - 13 * reach + sin(a * 2) * 4
    st.blink = max(beat(0.301, 0.347, 0.477, 0.535), beat(0.634, 0.71, 0.773, 0.846))
    st.happy = 1
    st.cheek = 0.13 + 0.34 * nick
    st.smile = 1
    st.brow = 9 * reach
    st.mouth = beat(0.212, 0.299, 0.32, 0.361) + chew * 0.41
    st.chin = 10 * chew
    const y = 705 - 154 * reach - 156 * up - 14 * crunch + 7 * sin(a * 2)
    const ang = -2.9 * sin(a * 2)
    noodle = { y, ang, nick, amount: 1 }
    wig = sin(2 * a) * 5
    arms = (d) => [
      171,
      572 - 51 * reach,
      247 + reach * 12,
      817 - 121 * reach - 35 * up,
      156,
      y + 194 + d * ang * 2.4,
      95 + 7 * reach,
      0,
      1,
      0.95
    ]
  }

  if (mode === 'sleep') {
    const lag = (1 - cos(a - 0.38)) * 0.5
    const flick = beat(0.35, 0.395, 0.415, 0.524) + 0.48 * beat(0.495, 0.545, 0.56, 0.615)
    Object.assign(st, { tilt: -2 * lag, dy: 0, blink: 1, smile: 0.72, ears: 10, earFlip: -13 * flick })
  }
  return {
    mode, st, left: jointValues(arms(-1)), right: jointValues(arms(1)), leftFoot, rightFoot, hip, wig, lean, dip, sw, air,
    noodle, grooming, bodyTurn, ruff, secondHeart, heartTime: t, curl: mode === 'sleep' ? 1 : 0,
    breath: b * 0.5, lag: (1 - cos(a - 0.38)) * 0.5
  }
}
export type Pose = ReturnType<typeof poseAt>

function angleDelta(start: number, end: number) {
  const rad = (end - start) * Math.PI / 180
  return Math.atan2(Math.sin(rad), Math.cos(rad)) * 180 / Math.PI
}

// Rotate the two arm bones around their joints. Straight interpolation of
// opposite wrist positions would fold the entire forearm through the elbow.
function reach(a: Arm, b: Arm, k: number): Arm {
  const arm = jointValues(a.map((value, i) => lerp(value, b[i], k)))
  for (const i of [2, 4]) {
    const ax = a[i] - a[i - 2], ay = a[i + 1] - a[i - 1]
    const bx = b[i] - b[i - 2], by = b[i + 1] - b[i - 1]
    const delta = Math.atan2(ax * by - ay * bx, ax * bx + ay * by)
    const theta = Math.atan2(ay, ax) + k * delta
    const length = lerp(Math.hypot(ax, ay), Math.hypot(bx, by), k)
    arm[i] = arm[i - 2] + Math.cos(theta) * length
    arm[i + 1] = arm[i - 1] + Math.sin(theta) * length
  }
  arm[6] = a[6] + k * angleDelta(a[6], b[6])
  return arm
}

export function transitionMs(from: Pose, to: Motion) {
  if (to === 'drag') return from.curl ? 240 : from.mode === 'dance' || from.mode === 'greet' ? 200 : 120
  if (to === 'sleep') return 800
  if (from.curl) return to === 'greet' || to === 'idle' ? 640 : 360
  if (to === 'dance') return 200 // First high paw, half a sweep after the downbeat.
  if (from.mode === 'dance') return 320
  if (to === 'happy' || to === 'snack') return 200
  if (from.air || to === 'reply') return 240
  return 320
}

export function blendPose(from: Pose, to: Pose, progress: number): Pose {
  if (progress <= 0) return from
  if (progress >= 1) return to
  const body = ease(progress)
  const paws = ease((progress - 0.06) / 0.94)
  const mix = (a: number, b: number) => lerp(a, b, body)
  const foot = (a: Foot, b: Foot) => ({ x: mix(a.x, b.x), lift: mix(a.lift, b.lift), pitch: mix(a.pitch, b.pitch) })
  const st = { ...from.st }
  for (const key of Object.keys(st) as (keyof Expression)[]) {
    st[key] = mix(from.st[key], to.st[key])
  }
  const noodle = {
    y: lerp(from.noodle.y, to.noodle.y, paws),
    ang: mix(from.noodle.ang, to.noodle.ang),
    nick: mix(from.noodle.nick, to.noodle.nick),
    amount: lerp(from.noodle.amount, to.noodle.amount, paws)
  }
  return {
    mode: to.mode, st, noodle,
    left: reach(from.left, to.left, paws), right: reach(from.right, to.right, paws),
    leftFoot: foot(from.leftFoot, to.leftFoot), rightFoot: foot(from.rightFoot, to.rightFoot),
    grooming: mix(from.grooming, to.grooming),
    bodyTurn: mix(from.bodyTurn, to.bodyTurn),
    ruff: mix(from.ruff, to.ruff),
    hip: mix(from.hip, to.hip), wig: lerp(from.wig, to.wig, paws), lean: mix(from.lean, to.lean),
    dip: mix(from.dip, to.dip), sw: mix(from.sw, to.sw), air: mix(from.air, to.air),
    curl: mix(from.curl, to.curl), breath: mix(from.breath, to.breath), lag: mix(from.lag, to.lag),
    secondHeart: mix(from.secondHeart, to.secondHeart),
    heartTime: to.secondHeart ? to.heartTime : from.heartTime
  }
}

export function sampleMotion(mode: Motion, elapsedMs: number, from?: Pose, dragLean = 0, speechPulse?: number,
  timing?: { distance?: number; idleOffset?: number }): Pose {
  const ms = Math.floor(Math.max(0, elapsedMs) / frameMs) * frameMs
  const duration = from ? transitionMs(from, mode) : 0
  // Aim at the first frame after the transition. Tracking a moving wrist can
  // cross the ±180° seam halfway through a reach and reverse its direction.
  // The clip clock keeps running so dance beats and crunches stay in sync.
  const at = Math.max(ms, duration) + (mode === 'idle' ? timing?.idleOffset ?? 0 : 0)
  const next = poseAt(mode, phaseAt(mode, at), dragLean, at, timing?.distance)
  // A speech pulse follows the text rhythm, including quiet punctuation.
  // Keep authored bites, laughter, yawns and the surprised intake of breath.
  if (speechPulse !== undefined && !['snack', 'giggle', 'doze', 'surprise'].includes(mode)) {
    next.st.mouth = cl(speechPulse) * (0.56 + 0.4 * Math.sin(ms / 47))
    next.st.chin += 4 * next.st.mouth
  }
  return from && ms < duration ? blendPose(from, next, ms / duration) : next
}

export function posterPose(mode: Motion) {
  return poseAt(mode, motions[mode].poster)
}
