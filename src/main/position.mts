import { walk } from '../shared/motions.mts'

type Point = { x: number; y: number }
type Area = Point & { width: number; height: number }

export const size = { width: 296, height: 302 }

// Return a signed travel distance in desktop DIPs. Leave the adjacent chat
// panel uncovered, allowing for the transparent margins around the pet.
export function walkDistance(pet: Area, area: Area, panel?: Area) {
  let left = pet.x - area.x
  let right = area.x + area.width - pet.x - pet.width
  if (panel && panel.y < pet.y + pet.height && panel.y + panel.height > pet.y) {
    const margin = 72
    if (panel.x < pet.x) left = Math.min(left, pet.x - panel.x - panel.width + margin)
    else right = Math.min(right, panel.x - pet.x - pet.width + margin)
  }
  const distance = Math.max(0, Math.min(walk.distance, Math.max(left, right)))
  return right > left ? distance : -distance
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
