type Point = { x: number; y: number }
type Area = Point & { width: number; height: number }

export const size = { width: 296, height: 302 }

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
