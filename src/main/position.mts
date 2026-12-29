import { motions, walk, type EdgeMotion, type Travel, type TravelMotion } from '../shared/motions.mts'

type Point = { x: number; y: number }
type Area = Point & { width: number; height: number }

export const size = { width: 296, height: 302 }

export function edgeAt(pet: Area, area: Area): EdgeMotion | undefined {
  // A native window edge may round outwards by a DIP on scaled displays.
  if (pet.y <= area.y + 1) return 'hang'
  if (pet.y + pet.height >= area.y + area.height - 1) return 'peek'
  if (pet.x <= area.x + 1) return 'clingLeft'
  if (pet.x + pet.width >= area.x + area.width - 1) return 'clingRight'
}

// Each direction is a ray. Clip the entire ray at first contact so a
// diagonal never slides along the wall or cuts through the chat panel.
export function walkRoute(pet: Area, area: Area, motion: TravelMotion, panel?: Area, random = Math.random): Travel {
  const spec = motions[motion]
  const xs = 'x' in spec ? [spec.x] : motion === 'climb' ? [0] : [-1, 1]
  const ys = 'y' in spec ? [spec.y] : motion === 'walk' ? [0] : [-1, 1]
  const routes = []
  for (const x of xs) for (const y of ys) {
    const roomX = x < 0 ? pet.x - area.x : area.x + area.width - pet.x - pet.width
    const roomY = y < 0 ? pet.y - area.y : area.y + area.height - pet.y - pet.height
    // Shorter vertical strides keep the hind paws under the body.
    const room = Math.min(x ? roomX : Infinity, y ? roomY : Infinity)
    const stride = y ? walk.climbDistance : walk.distance
    // Leave room for a final approach instead of stranding the pet just
    // short of a boundary that would always be rejected as too close.
    let length = room > stride ? Math.min(stride, room - 60) : room
    if (panel) {
      // Only the painted part matters. Intersect the horizontal and
      // vertical time ranges during which the pet would cover the panel.
      const overlap = (before: number, after: number, direction: number) => {
        if (direction > 0) return [before, after]
        if (direction < 0) return [-after, -before]
        return before < 0 && after > 0 ? [-Infinity, Infinity] : [Infinity, Infinity]
      }
      // Climbs and slopes spread the paws up to 99 DIPs from the centre.
      const inset = y ? 46 : 72
      const [xIn, xOut] = overlap(panel.x - pet.x - pet.width + inset, panel.x + panel.width - pet.x - inset, x)
      const [yIn, yOut] = overlap(panel.y - pet.y - pet.height + 8, panel.y + panel.height - pet.y - 60, y)
      const hit = Math.max(xIn, yIn)
      if (hit >= 0 && hit < Math.min(xOut, yOut)) length = Math.min(length, hit)
    }
    if (length > 0) routes.push({ dx: x * length, dy: y * length, length })
  }
  // Avoid spending a whole clip shuffling a few pixels near a corner.
  if (!routes.length) return { dx: 0, dy: 0 }
  const minimum = Math.min(60, Math.max(...routes.map(route => route.length)))
  const choices = routes.filter(route => route.length >= minimum)
  const { dx, dy } = choices[Math.floor(random() * choices.length)]
  return { dx, dy }
}

export function besidePet(pet: Area, area: Area, width: number, height: number): Area {
  width = Math.min(width, area.width)
  height = Math.min(height, area.height)
  const left = pet.x - area.x
  const right = area.x + area.width - pet.x - pet.width
  const x = left >= width || left >= right ? pet.x - width : pet.x + pet.width
  const y = pet.y + pet.height - height
  return { ...keepOnScreen({ x, y, width, height }, area), width, height }
}

export function keepOnScreen(point: Point & Partial<typeof size>, area: Area): Point {
  return {
    x: Math.max(area.x, Math.min(point.x, area.x + area.width - (point.width ?? size.width))),
    y: Math.max(area.y, Math.min(point.y, area.y + area.height - (point.height ?? size.height)))
  }
}

export function defaultPosition(area: Area): Point {
  return keepOnScreen({
    x: area.x + area.width - size.width - 28,
    y: area.y + area.height - size.height - 8
  }, area)
}
