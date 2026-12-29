import { modelSize, type Pose } from './pose.mts'

type Color = string | CanvasGradient
type Snack = Pose['noodle']
// Reuse the ink outlines. Fractional coordinates usually belong to moving joints
// and must not accumulate in memory during an all-day desktop session.
const outlines = new Map<string, Path2D>()
function path(data: string) {
  if (data.includes('.')) return new Path2D(data)
  const existing = outlines.get(data)
  if (existing) return existing
  const shape = new Path2D(data)
  if (outlines.size < 192) outlines.set(data, shape)
  return shape
}

// Bandit C. The shoulder plane is mirrored around x=500. Feet rest at y=1490.
export function paintBandit(c: CanvasRenderingContext2D, pose: Pose, size: number, offsetX = 0, offsetY = 0, thumbnail = false) {
  const { st, hip, wig, lean, dip, sw, air, noodle, secondHeart, heartTime, curl, breath, lag, bodyTurn, cling, hang, peek } = pose
  const { PI, sin, cos, abs, hypot, min, max } = Math,
    rad = PI / 180,
    τ = PI * 2,
    ink = '#150e0c'
  const cl = (x: number) => min(1, max(0, x))
  const pts = (...aa: (string | number | number[])[]) => aa.flat().join(' ')
  const save = () => c.save(),
    restore = () => c.restore()
  function tr(x: number, y: number, deg = 0, sx = 1, sy = 1) {
    c.translate(x, y)
    c.rotate(deg * rad)
    c.scale(sx, sy)
  }
  function rotate(x: number, y: number, deg: number, sx = 1, sy = 1) {
    tr(x, y, deg, sx, sy)
    c.translate(-x, -y)
  }
  function sym(fn: (d: number) => void) {
    for (const d of [-1, 1]) {
      save()
      tr(500, 0, 0, d)
      fn(d)
      restore()
    }
  }
  function col(g: CanvasGradient, colors: string[]) {
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
    return g
  }
  function lin(x: number, y: number, u: number, v: number, ...colors: string[]) {
    return col(c.createLinearGradient(x, y, u, v), colors)
  }
  function gr(x: number, y: number, r: number, ...colors: string[]) {
    return col(c.createRadialGradient(x, y, 0, x, y, r), colors)
  }
  function paint(p: Path2D, f: Color | null, o?: Color, w = 9) {
    if (f) {
      c.fillStyle = f
      c.fill(p)
    }
    if (o) {
      c.lineWidth = w
      c.strokeStyle = o
      c.stroke(p)
    }
  }
  function draw(d: string, f: Color | null, o?: Color, w?: number) {
    paint(path(d), f, o, w)
  }
  const l = (d: string, o = ink, w = 6) => draw(d, null, o, w),
    clip = (d: string) => c.clip(path(d))
  function el(x: number, y: number, rx: number, ry: number, f: Color, o?: Color, w?: number) {
    const p = new Path2D()
    p.ellipse(x, y, Math.max(0.001, rx), Math.max(0.001, ry), 0, 0, τ)
    paint(p, f, o, w)
  }
  function shade(x: number, y: number, rx: number, ry: number, k = 0.27) {
    save()
    tr(x, y, 0, rx, ry)
    c.globalAlpha *= k
    el(0, 0, 1, 1, gr(0, 0, 1, '#562f23', '#673a2c99', '#74432c00'))
    restore()
  }
  function head(st: Pose['st']) {
    const {
      tilt = 0,
      dx = 0,
      dy = 0,
      brow = 0,
      ears = 0,
      earFlip = 0,
      blink = 0,
      happy = 0,
      lookX = 0,
      lookY = 0,
      smile = 1,
      mouth = 0,
      cheek = 0,
      smug = 0,
      crumb = 0,
      chin = 0
    } = st
    save()
    tr(dx, dy)
    rotate(500, 356, tilt)
    sym((d) => {
      save()
      rotate(138, 188, ears + earFlip * (d == 1 ? 1 : -0.25), 1, 1)
      draw(
        'M46 157C108 82 212 33 246 100C279 168 222 226 177 258Z',
        lin(152, 74, 184, 227, '#eed2bd', '#bd9a87', '#876654'),
        ink,
        10
      )
      draw('M85 125C155 54 243 59 231 130C225 170 204 200 173 221L118 184Z', '#f2d7c2')
      draw('M106 163C145 100 206 85 217 123Q227 164 164 209Z', gr(124, 190, 96, '#241613', '#58423c', '#ab8876'))
      draw('M112 159Q135 125 181 121Q149 126 125 167Z', '#261a18')
      draw('M118 146Q151 107 187 104Q150 98 118 146Z', '#4b362e')
      restore()
    })
    const face =
      'M498 115 Q535 111 570 127 C681 161 685 258 765 298 L728 294 Q794 329 795 369 L751 351 Q798 390 786 419 L740 412 Q757 417 765 428 C709 460 574 435 501 477 C420 440 299 463 243 431 L263 417 Q244 415 213 424 Q204 394 249 353 L205 374 Q208 339 266 304 L230 309 C308 270 306 180 412 128 Q438 116 470 117 L452 103 Q471 100 486 111 Q496 96 518 90 L508 114 Z'
    draw(face, gr(488, 130, 350, '#d5b6a2', '#b99785', '#d8b7a3', '#966f5e'), ink, 9)
    save()
    clip(face)
    draw(
      'M222 385 Q350 410 500 358 Q670 417 784 382L784 471L493 498L237 453Z',
      lin(505, 406, 505, 475, '#eaceb8', '#946d5d')
    )
    draw('M256 420 Q397 422 456 453 L541 492 L557 449 Q670 433 751 402 Q652 417 555 410Z', '#62483e')
    sym(() => {
      draw(
        'M19 203 C55 147 120 199 151 237 Q194 286 260 307 L226 303 C271 329 289 356 298 383 L255 366 Q283 398 286 422 Q233 405 176 421 Q86 417 42 380Z',
        gr(153, 334, 148, '#fff2df', '#f4d9c1', '#d8af97')
      )
      draw(
        'M26 229 C39 184 123 274 207 294 L164 286 Q203 308 224 364 L208 350 Q213 384 185 414 L193 399 C143 429 48 450 0 451 L0 336L44 321Q13 274 26 229Z',
        gr(72, 270, 192, '#31211f', '#5a463f', '#806457')
      )
      draw(
        'M30 235 C-6 211 32 158 91 190 C137 213 172 273 246 299 Q186 291 168 286 L197 298 C118 288 102 210 30 235Z',
        lin(44, 194, 172, 292, '#f8deca', '#f0d1bb', '#edd0b8')
      )
      draw('M58 321 Q123 324 190 385 Q186 418 107 411 L33 365Z', '#e8cab566')
    })
    restore()
    save()
    tr(34 * st.turn, chin)
    rotate(500, 350, 0, 1 - 0.06 * abs(st.turn))
    sym((d) => {
      const y = 271 + 1 * d
      save()
      tr(72, y)
      rotate(0, 0, 5)
      el(-2, -4, 48, 51, '#3e29221c')
      const open = cl(1 - blink)
      if (open > 0.075) {
        const lid = (happy > 0.5 ? 6 : -3) * blink,
          top = (happy > 0.5 ? -15 : 15) * blink
        const aperture = pts(
          'M',
          -29,
          lid,
          'C',
          -28,
          -39 * open + top,
          28,
          -41 * open + top,
          30,
          lid,
          'C',
          30,
          36 * open + top,
          -26,
          39 * open + top,
          -29,
          lid,
          'Z'
        )
        draw(aperture, '#fff5e5', ink, 8)
        save()
        clip(aperture)
        const px = -6 + d * lookX,
          py = -1 + lookY
        el(px, py, 21, 24, gr(px + 3, py + 13, 26, '#b47440', '#56301a', '#1b1110'), ink, 3)
        el(px, py - 3, 14, 17, '#100b0b')
        el(px - d * 7, py - 10, 5.8, 5.9, '#fff')
        el(px + 6 * d, py + 9, 1.9, 1.9, '#efc498')

        restore()
      }
      if (open <= 0.075) {
        if (happy > 0.5) draw('M-34 4 Q0 -40 36 5 Q36 10 31 9 Q0 -6 -29 11 Q-36 11 -34 4Z', ink)
        else draw('M-33 -4Q0 22 35 -5Q33 20 1 20Q-24 21 -33 -4Z', ink)
      }
      restore()
      save()
      tr(72, 203 - brow - 12 * smug * d)
      rotate(1, 0, (st.worry || 0) * 18 - smug * d * 20)
      draw('M-28 0 C-22 -17 14 -11 39 17 C12 4 -4 5 -21 4 Q-28 4 -28 0Z', '#44302a')
      restore()
    })
    tr(16 * st.turn, 0)
    el(500, 409, 79, 18, '#61433c80')
    const muzzle =
      'M498 299C469 287 449 317 424 334 Q408 347 390 355 L409 353 Q382 381 416 402 Q490 452 580 405 Q607 388 595 372 L617 379 Q590 358 582 339 C560 322 528 291 498 299Z'
    draw(muzzle, gr(474, 329, 110, '#ffecdb', '#f5ddc7', '#dfbda6'))

    l('M496 344 L496 377', ink, 6)
    if (mouth > 0.02) {
      el(497, 384, 10 + 10 * mouth, 19 * mouth, '#48211a', ink, 4)
      el(498, 385 + mouth * 8, 10 * mouth, 6 * mouth, '#e78568')
    }
    if (mouth < 0.48) {
      const h = smile >= 0 ? 376 + smile * 13 : 376
      const len = 25 + max(0, smile) * 39
      l(
        pts(
          'M',
          496 - len,
          376 - 6 * smile,
          'Q',
          496 - len * 0.65,
          h,
          496,
          377,
          'Q',
          496 + len * 0.7,
          h,
          496 + len,
          377 - 12 * smile - 5 * smug
        ),
        ink,
        6
      )
    }
    draw(
      'M456 317C472 294 525 297 530 323Q533 344 496 358Q461 353 455 331Q453 323 456 317Z',
      lin(496, 299, 496, 355, '#8c6f60', '#40302a', '#1e1110'),
      ink,
      5
    )
    draw('M465 315 Q489 299 515 314 Q485 320 465 315', '#b69987')
    el(472, 333, 9, 7.5, '#170d0c')
    el(513, 333, 9, 7.5, '#170d0c')
    if (crumb > 0) {
      save()
      c.globalAlpha *= cl(crumb)
      for (let [x, y, r] of [
        [581, 394, 8],
        [599, 383, 4.5]
      ])
        el(x, y, r, r * 0.89, '#ffc05c', '#93532b', 2)
      restore()
    }
    sym(() => {
      if (cheek > 0) {
        save()
        c.globalAlpha *= cheek
        el(157, 368, 50, 26, gr(157, 367, 50, '#fc7a60', '#ff876d00'))
        restore()
      }
      for (let i = 0; i < 3; i++) {
        save()
        tr(61, 339 + 12 * i)
        rotate(0, 0, 14 * i - 3)
        draw('M0 0 Q98 -33 202 0 Q101 -25 0 5 Q-9 4 0 0', '#fff7e9')
        restore()
      }
    })
    restore()
    restore()
  }

  function feet(dangling = 0, swing = 0) {
    sym((d) => {
      save()
      const u = dangling
      const foot = d < 0 ? pose.leftFoot : pose.rightFoot
      // Connect the haunch to the same moving ankle as the foot, including
      // the long outside step when the opposite knee is high.
      if (pose.ruff) {
        save()
        c.globalAlpha *= pose.ruff
        const x = 163 + d * foot.x, y = 1414 - foot.lift
        const calf = pts('M86 1230 Q', x - 46, y - 105, x - 38, y,
          'Q', x, y + 43, x + 43, y + 12, 'Q', x + 75, y - 88, '207 1225Z')
        draw(calf, lin(x, y - 110, x, y + 8, '#966e5d', '#68483c', '#402c26'), ink, 10)
        restore()
      }
      tr(204 + u * 17 + d * foot.x, 1414 - u * 19 + swing * d * 14 - foot.lift, d * foot.pitch)
      rotate(-56, 2, u * (48 + 14 * d * swing), 1, 0.99 + u * 0.06)
      draw(
        'M-86 -47 C-27 -48 -11 -7 31 2 Q69 11 71 44 Q71 61 54 62 Q38 78 12 70 Q-5 84 -24 76 C-71 62 -116 60 -89 2 Z',
        lin(-14, -17, 30, 64, '#352521', '#6e4e42', '#372622'),
        ink,
        10
      )
      draw('M-84 12 Q-25 -4 -8 5 Q-55 10 -84 28Z', '#946e5b')
      draw('M-29 8 Q3 26 6 71 Q-5 81 -14 67 Q-1 58 -29 8M5 6 Q40 19 48 68 Q42 74 38 70 Q44 45 5 6', ink)
      restore()
    })
  }
  function soles(unfold: number) {
    sym(d => {
      const foot = d < 0 ? pose.leftFoot : pose.rightFoot
      tr(212 + d * foot.x, 1360 + 70 * unfold - foot.lift, d * foot.pitch, 1, unfold)
      draw('M-63 -202 Q-54 5 -85 85 C-124 182 -59 217 4 212 C91 208 112 153 78 78 Q54 11 61 -202Z',
        lin(-62, -17, 24, 190, '#946d5b', '#634639', '#382722'), ink, 11)
      const pad = gr(0, 109, 60, '#ffb9ac', '#dc8779')
      draw('M-47 96 C-55 75 -26 72 -18 58 Q-1 37 17 58 C27 73 55 71 47 99 Q42 116 15 110 Q0 105 -16 111 Q-43 117 -47 96Z',
        pad, '#402520', 6)
      for (const i of [-3, -1, 1, 3]) {
        save()
        tr(i * 19, 151 - 3 * i * i, -i * 4)
        el(0, 9, 24, 34, gr(0, 2, 37, '#795446', '#493028'), ink, 7)
        el(-1, 6, 14, 19, '#f5a797', '#42261f', 4)
        el(-5, 0, 5, 6, '#ffd5c1')
        restore()
      }
    })
  }
  function rump() {
    save()
    const shape =
      'M501 651 C325 649 220 849 205 935 L236 911 Q172 999 196 1040 L221 1005 Q188 1082 206 1149 L222 1111 Q194 1249 258 1318 L257 1283 Q303 1413 399 1432 Q433 1394 438 1353 Q468 1379 520 1382 L499 1360 Q544 1383 572 1388 L574 1360 L616 1428 Q715 1396 745 1280 L740 1325 Q794 1247 778 1112 L795 1148 Q814 1096 783 1006 L807 1038 Q825 978 768 905 L798 934 C780 820 671 654 501 651Z'
    draw(shape, gr(483, 845, 622, '#d5b59f', '#bd9a86', '#be9d89', '#896659'), ink, 11)
    save()
    clip(shape)
    sym(() => {
      draw(
        'M186 851 Q263 898 286 1020 L258 993 Q302 1110 275 1249 Q277 1126 234 1083 L243 1169 Q200 1072 184 1031Z',
        '#e0bba25e'
      )
      draw(
        'M281 1088Q283 1221 225 1305 L251 1264Q209 1380 122 1413 Q180 1388 190 1335 L160 1361 Q255 1236 214 1186 Z',
        '#704b3c60'
      )
      draw(
        'M71 1366Q159 1214 141 1172 L144 1222 Q167 1186 179 1148 Q189 1234 152 1287 Q213 1250 234 1193 Q212 1319 109 1385Z',
        '#7d594964'
      )
      draw('M73 1358 Q80 1380 99 1405 L113 1377 L119 1432 Q92 1437 73 1358', '#664637')
      draw('M150 1041 Q193 1087 227 1099 Q195 1085 194 1054 L189 1077 Q179 1071 150 1041Z', '#967261')
    })
    draw(
      'M242 1209 Q307 1294 389 1260 Q507 1236 592 1263 Q681 1295 731 1212 Q676 1309 595 1298 L620 1282 Q520 1314 528 1370 L481 1318 Q474 1371 442 1350 Q443 1304 371 1275 L385 1299 Q287 1290 242 1209',
      '#724e3e55'
    )
    draw('M395 1303 Q454 1351 478 1340 Q446 1343 429 1378Z', '#7c5949')
    restore()
    restore()
  }
  function torso() {
    save()
    const edge = 'M230 927 Q229 856 263 764 Q268 622 299 531 Q367 392 491 407 Q672 378 721 567 C750 676 722 779 772 909'
    const back = edge + ' Q755 1118 625 1202 Q510 1290 342 1179 Q221 1103 230 927Z'
    draw(back, gr(494, 701, 517, '#d8b49f', '#c5a28f', '#bc9a87'))
    l(edge, ink, 11)
    sym(() => {
      draw(
        'M168 556 Q235 696 202 924 Q183 973 143 1034 L153 984 Q80 1057 78 1126 Q80 1042 143 961 Q220 830 168 556',
        '#6949366b'
      )
      draw('M221 732 Q192 892 122 994 Q147 957 136 982 Q221 903 221 732', '#64433672')
    })
    draw(
      'M451 1008 Q447 1088 487 1124 C453 1066 593 1036 583 959 C602 1035 500 1080 495 1145 Q434 1112 451 1008Z',
      '#9c7664'
    )
    draw('M451 1007 Q443 1101 490 1138 Q440 1114 451 1007M485 1125Q473 1081 561 1011Q486 1085 485 1125', '#6c4a3e')
    restore()
  }
  function bib() {
    const chest =
      'M500 427 Q661 395 755 518 L713 501 Q770 541 771 579 L703 547 Q732 571 738 608 L696 580 Q710 614 714 645 L633 585 Q699 666 668 736 Q653 684 600 654 Q656 742 591 839 Q611 792 561 754 Q574 832 508 889 Q524 842 480 776 Q464 808 465 852 Q422 830 406 752 L395 807 Q357 739 395 663 Q351 670 325 736 Q305 688 343 626 L293 660 Q294 611 320 556 L235 578 Q245 544 290 501 L250 519 Q316 394 500 427Z'
    draw(chest, gr(490, 565, 326, '#f2d5c1', '#eac9b3', '#dfbda6', '#c49f8b'))
    collar()
    sym(() => {
      draw(
        'M0 508 Q41 454 137 471 L121 474 Q166 478 195 500 Q96 471 0 529M111 553 Q173 564 220 611 L169 591 L193 639 Q154 587 111 553',
        '#90645366'
      )
      draw('M179 631Q125 604 88 563Q158 632 152 703 L143 666 Q181 706 176 736 Q185 689 150 635Z', '#95685652')
    })
    draw('M334 464 Q463 459 515 525 Q559 477 642 464 Q542 407 334 464Z', '#67473562')
  }
  function collar(overArms = false) {
    sym(() => {
      if (overArms) clip('M99 485H310V650H99Z')
      draw(
        'M0 450 C83 418 189 433 258 517 L214 502 Q261 540 271 579 L229 555 Q217 537 187 519 L202 551 Q116 505 66 523 L129 478 Q41 496 0 529Z',
        lin(107, 447, 123, 552, '#9b7363', '#eaccb9', '#f7ddca')
      )
      if (overArms) {
        draw('M102 497 Q172 471 227 519 Q251 544 266 575 L216 549 L230 584 Q198 568 169 566 L183 589 Q136 558 99 546 L125 526Z',
          lin(156, 495, 167, 579, '#f3d3bc', '#f7ddca', '#e7bfa5'))
      }
      l('M0 449 C83 418 189 433 258 517 L218 504 Q263 533 271 579 L223 550', ink, 10)
    })
  }
  function tail(wig = 0, loose = 0) {
    save()
    if (loose) {
      tr(503, 1302, wig, 1, 1.16)
      const tip = pose.tailTip
      const shape = hang ? pts('M-60 -90 C-90 10 -114 77 -102 132 L-110 124 Q-101 218',
        tip - 47, 253, 'Q', tip, 284, tip + 48, 250, 'Q104 207 107 134 L99 142 Q105 37 76 -90Z') :
        'M-60 -90 C-94 29 -139 186 -24 259 Q4 277 34 254 C125 184 88 72 76 -90Z'
      draw(shape, lin(-84, 163, 80, 162, '#8e695a', '#e1bda7', '#9b7360'), ink, 10)
      save()
      clip(shape)
      for (let y of [20, 135, 240])
        draw(
          pts('M-116', y - 53, 'Q', tip - 6, y + 42, 116, y - 54, 'v65Q', 4 + tip, y + 110, -116, y + 15, 'Z'),
          lin(-90, y, 85, y, '#4a332b', '#75544b', '#352523')
        )
      restore()
    } else {
      // Uncurl the striped end as the tail lifts, keeping its root under
      // the rump even in the deepest downhill lean.
      const lift = pose.ruff * cl(-wig / 38)
      tr(42 * lift, -48 * lift)
      rotate(699, 1358, 0, 1 + 0.26 * pose.ruff + 0.19 * lift, 1 + 0.12 * lift)
      rotate(699, 1358, wig)
      const shape = 'M664 1266 C769 1166 863 1170 890 1249 C919 1345 793 1432 660 1407Z'
      draw(shape, lin(778, 1198, 843, 1400, '#dab69c', '#997464', '#835f51'), ink, 11)
      save()
      clip(shape)
      draw(
        'M738 1202 Q845 1210 799 1395 L739 1427 Q806 1310 699 1229ZM815 1186 Q914 1233 847 1382 L914 1347 L904 1208Z',
        lin(770, 1214, 805, 1380, '#7d5c50', '#4e362e')
      )
      draw('M743 1229 Q838 1180 878 1255 Q830 1217 770 1263Z', '#fff4de38')
      restore()
    }
    restore()
  }

  // Joint tuple: shoulder x/y, elbow x/y, wrist x/y, paw angle, spread, grip, scale.
  // Draw the arms behind the face, then the paws in front of the face and snack.
  function limb(side: number, pass: 1 | 2) {
    const [ax, ay, ex, ey, wx, wy, angle, spread = 0, grip = 0, thin = 1] = side > 0 ? pose.right : pose.left
    if (pass === 1) {
      const S = [ax, ay],
        E = [ex, ey],
        W = [wx, wy],
        add = (u: number[], v: number[], r = 1) => [u[0] + v[0] * r, u[1] + v[1] * r]
      const vec = (u: number[], v: number[]) => {
        let dx = v[0] - u[0],
          dy = v[1] - u[1],
          len = hypot(dx, dy) || 1
        return [dx / len, dy / len]
      }
      const norm = (u: number[]) => [u[1], -u[0]],
        v = vec(S, E),
        z = vec(E, W),
        n = norm(v),
        m = norm(z)

      // Tuck the far shoulder under the ruff in three-quarter view.
      const inset = 12 * max(0, side * bodyTurn)
      const R = 74 * thin,
        beta = 0.555 * R,
        A = add(S, n, (68 - inset) * thin),
        B = add(S, n, -64 * thin),
        OUT = add(E, n, R),
        IN = add(E, n, -R),
        U = add(E, m, R),
        V = add(E, m, -R),
        C = add(W, m, 39 * thin),
        D = add(W, m, -39 * thin)
      const topOut = pts('M', A, 'C', add(add(S, v, 46), n, (85 - inset) * thin), add(add(E, v, -60), n, 85 * thin), OUT)
      const topIn = pts('C', add(add(E, v, -51), n, -74 * thin), add(add(S, v, 57), n, -92 * thin), B)
      const cap = pts(
        'C',
        add(OUT, v, beta),
        add(add(E, v, R), n, beta),
        add(E, v, R),
        'C',
        add(add(E, v, R), n, -beta),
        add(IN, v, beta),
        IN
      )
      const fore = pts(
        'M',
        U,
        'C',
        add(add(E, z, 56), m, 74 * thin),
        add(add(W, z, -49), m, 49 * thin),
        C,
        'L',
        D,
        'C',
        add(add(W, z, -52), m, -44 * thin),
        add(add(E, z, 44), m, -75 * thin),
        V
      )
      const back = pts(
        'C',
        add(V, z, -beta),
        add(add(E, z, -R), m, -beta),
        add(E, z, -R),
        'C',
        add(add(E, z, -R), m, beta),
        add(U, z, -beta),
        U
      )
      let upper = pts(topOut, cap, topIn),
        lower = pts(fore, back),
        fill = lin(ax, ay, wx, wy, '#c4a08b', '#bd9987', '#cfab95', '#b18c79')
      const shoulder = pts('Q', add(S, v, -88), A)
      l(upper, ink, 20)
      if (pose.ruff) {
        save()
        c.globalAlpha *= pose.ruff
        l(pts('M', B, shoulder), ink, 17)
        restore()
      }
      l(lower, ink, 20)
      draw(pts(upper, shoulder), fill)
      draw(lower, fill)
      draw(
        pts(
          'M',
          add(add(E, n, 50), v, -75),
          'Q',
          add(E, n, 86),
          add(E, v, 59),
          'Q',
          add(E, n, 65),
          add(add(E, n, 50), v, -75)
        ),
        '#f6d0b752'
      )
      draw(
        pts(
          'M',
          add(E, m, 62),
          'Q',
          add(add(E, m, 63), z, 58),
          add(W, m, 20),
          'Q',
          add(add(E, m, 54), z, 56),
          add(E, m, 62)
        ),
        '#f1cbb04f'
      )
      const bend = v[0] * z[1] - v[1] * z[0],
        front = bend >= 0 ? -1 : 1
      const dot = v[0] * z[0] + v[1] * z[1]
      const depth = cl((0.86 - dot) * 1.35)
      if (depth > 0.04) {
        const f = front,
          wr = add(W, m, 37 * f * thin),
          mid = add(add(E, m, f * R), z, 25),
          ext = add(add(E, m, f * R * 0.95), z, -32)
        save()
        c.globalAlpha *= depth
        draw(pts('M', wr, 'Q', mid, ext, 'Q', add(add(E, m, 100 * f), z, 43), wr), '#80594896')
        draw(pts('M', wr, 'Q', mid, ext, 'Q', add(mid, m, 15 * f), wr), ink)
        restore()
      }
      draw(
        pts(
          'M',
          add(W, m, 39 * thin),
          'L',
          add(add(W, m, 7), z, -25),
          'L',
          add(add(W, m, 14), z, -7),
          add(add(W, m, -12), z, -24),
          add(W, m, -39 * thin),
          'Z'
        ),
        '#78594c'
      )
    } else {
      save()
      tr(wx, wy, angle, thin, thin)
      const hand = lin(-10, -8, 5, 119, '#715448', '#63483e', '#382722')
      const palm = 'M-36 -10 Q-49 16 -40 53 Q-33 82 -2 78 Q35 80 42 41 Q47 14 35 -8Z'
      if (spread > 0.26) {
        const r = spread
        draw(palm, hand, ink, 8)
        for (const [i, x] of [-0.96, -0.3, 0.32, 1].entries()) {
          const ax = x * 33,
            ay = 36 - 6 * abs(x),
            bx = ax + x * r * 37,
            by = ay + 58 - abs(x) * 9
          const width = i === 0 ? 24 : 26
          l(pts('M', ax, ay, 'Q', (ax + bx) / 2, by - 26, bx, by), ink, width + 9)
          l(pts('M', ax, ay, 'Q', (ax + bx) / 2, by - 26, bx, by), '#5d443a', width)
        }
        l(pts('M-18 16 Q-49 19 -48', 43 + 13 * r), ink, 28)
        l(pts('M-18 16 Q-49 19 -48', 43 + 13 * r), '#695044', 18)
      } else {
        const handShape = 'M-37 -12Q-58 12 -49 66Q-46 98 -25 98Q-9 132 10 105Q41 107 45 59Q51 25 39 -9'
        save()
        c.scale(1.07, 1 - 0.25 * grip)
        draw(handShape, hand, ink, 8)
        draw('M-32 40 Q-13 60 -23 103 L-30 95Q-21 71 -32 40 M2 36 Q24 57 14 109 L5 109 Q15 77 2 36', ink)
        draw('M-40 25Q-44 72 -33 87Q-47 45 -35 14', '#ae867061')
        restore()
      }
      el(0, -5, 37, 25, '#705347')
      draw('M-38 -12L-8 -27L-15 -13L14 -28L12 -16L35 -14L32 1L-35 3Z', '#705347')
      restore()
    }
  }
  function heart(x: number, y: number, size: number) {
    save()
    tr(x, y, -14, size, size)
    draw(
      'M0 37 C-21 15 -72 -9 -47 -44 Q-22 -63 0 -31 Q22 -61 45 -46 C74 -20 34 10 0 37Z',
      lin(0, -45, 0, 44, '#ff946f', '#f45849'),
      '#fff9e9',
      5
    )
    el(-26, -35, 8, 4, '#ffd4b6')
    restore()
  }

  function snack({ y, ang, nick, amount }: Snack) {
    save()
    tr(500, y + 177, ang, amount, amount)
    tr(0, -177)
    shade(5, 236, 195, 142, 0.26)
    const noodles = pts(
      'M-103 140L-112 22Q-114 6 -99 6Q-88 -6 -75 6 L-46 4',
      'Q-38',
      8 + 20 * nick,
      -19,
      6 + 24 * nick,
      'Q-6',
      8 + 38 * nick,
      9,
      6 + 34 * nick,
      'Q30',
      5 + 38 * nick,
      36,
      7 + 17 * nick,
      'Q53',
      7 + 16 * nick,
      62,
      3,
      'Q71 0 78 5Q105 -5 109 19L102 140Z'
    )
    draw(noodles, '#ed9637', '#41220e', 9)
    save()
    clip(noodles)
    for (let i = -5; i <= 5; i++) {
      const x = i * 21
      let p = pts('M', x, -13)
      for (let j = 0; j < 8; j++) p += pts(' q', j % 2 === 0 ? 17 : -17, 8, 0, 18)
      l(p, '#a95218', 18)
      l(p, '#ffd365', 12)
      l(p, '#ffed9c', 5)
    }
    restore()
    draw(noodles, null, '#653416', 5)
    const bag =
      'M-123 105L-102 114L-72 105L-48 117L-26 110L7 117L34 108L65 119L96 110L119 115 L108 199L122 296L98 307L72 299L54 307L22 300L0 309L-28 301L-52 307L-71 300L-97 307L-124 299L-110 210Z'
    draw(bag, lin(-115, 120, 114, 140, '#bd3419', '#fa6926', '#ef5427', '#ce4018', '#a12f17'), ink, 9)
    save()
    clip(bag)
    draw('M-130 266Q0 276 129 266L129 313H-130Z', '#ffbf39')
    draw('M-120 111L-72 143L-98 134L-54 172L-120 147M119 243L72 260L123 257', '#ffae596b')
    draw('M-122 106Q-1 146 122 109L123 84H-117Z', '#fcb354')
    restore()
    let points = []
    for (let i = 0; i < 10; i++) {
      let r = i % 2 === 0 ? 33 : 61
      points.push((i === 0 ? 'M' : 'L') + sin((τ * i) / 10) * r + ' ' + (196 - cos((τ * i) / 10) * r))
    }
    draw(points.join(' ') + 'Z', '#ffe697', '#fff2c8', 4)
    restore()
  }
  function sleepingBack() {
    save()
    rotate(567, 1200, 0, 1 + 0.013 * breath, 1 + 0.053 * breath)
    draw(
      'M48 1022 C30 730 254 519 501 471 L467 464 Q552 414 671 448 L658 425 Q921 474 1083 743 L1079 704 Q1184 817 1177 1028 L1160 1005 Q1158 1188 882 1216 L273 1210Z',
      gr(650, 711, 549, '#e4c2ac', '#cba892', '#a98574', '#745246'),
      ink,
      11
    )
    draw(
      'M515 769 Q579 595 861 561 L808 583 Q985 615 1095 765 Q1017 709 954 709 Q1033 736 1119 868 Q836 746 548 933Z',
      '#95716085'
    )
    draw('M510 731 Q573 535 846 526 Q673 578 648 648 L718 613 Q674 649 616 757Z', '#f2d5bc80')
    draw('M439 942 Q727 666 946 812 Q769 729 630 852 L689 787Z', '#68493f99')
    restore()
  }
  function tuckedPaws() {
    for (const i of [0, 1]) {
      save()
      tr(i ? 191 : 27, i ? 1139 : 1100, -13, 1.08, 1.15)
      draw(
        'M-114 25C-87 -72 103 -51 131 15 Q164 81 54 84Q27 86 24 72Q-12 99 -33 74 Q-80 90 -89 65Q-143 69 -114 25Z',
        lin(7, -50, 0, 81, '#8d6855', '#574036', '#392824'),
        ink,
        10
      )
      draw(
        'M-89 69 Q-92 25 -43 10 Q-84 33 -79 70 M-31 84 Q-37 33 4 22 Q-25 52 -19 85 M24 73 Q15 47 58 31 Q30 51 38 74',
        ink
      )
      restore()
    }
  }
  function curledTail() {
    save()
    rotate(764, 1235, 0, 1, 1 + 0.018 * lag)
    const tailShape =
      'M1104 787C1046 741 941 736 852 779Q759 823 690 905 Q643 955 518 949Q342 940 294 1088C242 1256 491 1275 715 1255Q1121 1226 1152 1002Q1173 854 1104 787Z'
    draw(tailShape, lin(766, 800, 837, 1236, '#e1c0aa', '#b8927c', '#c6a28d', '#886556'), ink, 13)
    save()
    clip(tailShape)
    draw(
      'M205 875L470 888Q603 1099 443 1262L234 1241Z M561 901 Q720 1081 568 1287 L737 1271 Q853 1105 715 842 Z M796 782 Q984 918 850 1244L1012 1207Q1090 925 939 705Z M1065 698Q1177 913 1119 1084L1271 998Z',
      lin(709, 875, 795, 1242, '#62463a', '#77574a', '#503a33', '#37241f')
    )
    draw('M283 1152Q419 1273 780 1191 L746 1218 Q1066 1115 1157 958L1139 1190L650 1360L280 1227Z', '#462d2b49')
    draw('M352 1027Q460 927 644 981Q529 971 476 1009L495 992Z', '#ffdfc647')
    restore()
    restore()
  }

  c.save()
  c.lineJoin = c.lineCap = 'round'

  const z = size / modelSize
  tr(size / 2 - 500 * z + offsetX, 64 * z + offsetY, 0, z, z)
  // Use the canvas itself as the screen edge. This keeps the hidden
  // parts out of hit testing and gives album cards the identical crop.
  const side = abs(cling)
  if (side || hang || peek) {
    if (thumbnail) {
      const zoom = 1 + 0.65 * side + 0.86 * hang + 0.65 * peek
      rotate(500 + 832 * Math.sign(cling), hang ? -64 : peek ? 1600 : 768, 0, zoom, zoom)
    }
    // Roll into the side first, then tuck the chest behind the edge.
    // At full tilt the rim crosses y=468, just under the chin.
    tr((832 + 300 * side) * cling, 1112 * peek - 1368 * hang)
    rotate(500, 768, -90 * cling)
  }
  // Fold the haunches around the same ground contact. The rounded back grows
  // from behind the chest while the head follows a single arc all the way down.
  shade(501 + 4 * curl, 1465 + 11 * curl, 398 + 346 * curl, 49 + 15 * curl,
    (0.29 - 0.15 * air + 0.02 * curl) * (1 - max(side, hang, peek)))
  if (air) {
    tr(0, -65 * air)
    rotate(501, 150, sw, 1 - 0.048 * air, 1 - 0.06 * air)
  }
  if (curl < 1) {
    save()
    rotate(500, 1440, 0, 1 + 0.4 * curl, 1 - 0.42 * curl)
    const rise = (pose.leftFoot.lift + pose.rightFoot.lift) * 0.24
    if (air < 1) {
      save()
      // The tail trails the turn, crossing behind the haunches.
      const side = 1 - 2 * pose.tailTurn
      tr(0, -rise - 64 * (1 - abs(side)))
      rotate(500, 1358, 0, side)
      rotate(675, 1340, 0, 1 - air, 1 - air)
      tail(wig)
      restore()
    }
    if (air > 0) {
      save()
      rotate(500, 1260, 0, air, air)
      rotate(503, 1302, 0, 1 + 0.54 * hang, 1 + 1.12 * hang)
      tail(wig, air)
      restore()
    }
    save()
    rotate(500, 1410, 0, 1 - curl, 1 - curl)
    // Roll from toes to the pads at the same ankle. Both silhouettes
    // stay opaque and meet behind the haunches during the turn.
    const unfold = cl((hang - 0.2) / 0.62)
    if (unfold < 1) {
      save()
      rotate(500, 1395, 0, 1, 1 - unfold)
      feet(air, sw * 0.08)
      restore()
    }
    if (unfold) soles(unfold)
    restore()
    tr(0, -rise)
    rotate(500, 1410, hip / 8.2)
    rump()
    restore()
  }
  if (curl > 0) {
    save()
    c.globalAlpha *= cl(curl * 2.6)
    rotate(510, 1440, 0, 0.46 + 0.54 * curl, 0.54 + 0.46 * curl)
    tr(0, 230)
    sleepingBack()
    restore()
  }
  const tuck = cl((curl - 0.46) / 0.20)
  function crouch() {
    tr(-186 * curl, 152 * cl((peek - 0.86) / 0.14))
    rotate(500, 1410, -11 * curl, 1 - 0.32 * curl, 1 - 0.74 * curl)
  }
  function shoulders() {
    tr(hip + 9 * bodyTurn, 119 * cl((side - 0.75) / 0.25))
    rotate(500, 953, lean + 2 * bodyTurn, 1 - 0.035 * abs(bodyTurn), 1 - dip / 500)
  }
  if (curl < 0.92) {
    save()
    crouch()
    c.globalAlpha *= cl((0.92 - curl) / 0.2)
    save()
    shoulders()
    torso()
    bib()
    restore()
    if (tuck < 1 && pose.grooming < 1) {
      c.globalAlpha *= 1 - tuck
      // Both paws move in front of the chest. Only the shoulders tuck
      // beneath the ruff, even when the head turns all the way to the side.
      sym(d => limb(d, 1))
      if (pose.ruff) {
        save()
        shoulders()
        c.globalAlpha *= pose.ruff
        collar(true)
        restore()
      }
    }
    restore()
  }
  save()
  const headScale = 1 + 0.35 * curl + 0.24 * (peek + side)
  tr(500 - 308 * curl, 361 + (886 + 5 * lag) * curl, -17 * curl, headScale, headScale)
  tr(-500, -361)
  head(st)
  restore()
  if (tuck < 1) {
    save()
    crouch()
    c.globalAlpha *= 1 - tuck
    // While washing, bring the wrists across the whiskers with the paws.
    if (pose.grooming > 0) {
      save()
      c.globalAlpha *= pose.grooming
      sym(d => limb(d, 1))
      restore()
    }
    if (noodle.amount > 0) snack(noodle)
    sym(d => limb(d, 2))
    restore()
  }
  if (secondHeart > 0) heart(820 + 32 * heartTime, 152 - 118 * heartTime, secondHeart)
  if (st.sparkle > 0) {
    const glint = (x: number, y: number, scale: number) => {
      save()
      tr(x, y, 10, scale, scale)
      draw('M0 -64 Q7 -8 48 0 Q7 8 0 64 Q-7 8 -48 0 Q-7 -8 0 -64Z', '#ffcc57', '#fff9e9', 7)
      restore()
    }
    glint(161, 190 - 44 * st.sparkle, st.sparkle)
    glint(94, 213, 0.52 * st.sparkle)
    glint(851, 128 - 30 * st.sparkle, 0.8 * st.sparkle)
  }
  if (curl > 0) {
    save()
    tr(0, 230)
    const paws = cl((curl - 0.63) / 0.37)
    if (paws > 0) {
      save()
      rotate(438, 1140, 0, paws, paws)
      tuckedPaws()
      restore()
    }
    const wrap = cl((curl - 0.28) / 0.72)
    if (wrap > 0) {
      rotate(895, 1190, 0, wrap, wrap)
      curledTail()
    }
    restore()
  }
  restore()
}
