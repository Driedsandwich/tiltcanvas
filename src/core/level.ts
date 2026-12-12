export const MIN_SIZE = 2
export const MAX_SIZE = 256
export const HEIGHT_PRECISION = 4096
export const MAX_HEIGHT = 4

export interface Point {
  x: number
  z: number
}

/** Heights are row-major, in units of board width after dividing by HEIGHT_PRECISION. */
export interface Level {
  version: 1
  size: number
  heights: number[]
  start: Point
  goal: Point
  friction: number
  parTime: number
  sourceCredit: string
}

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
export const gridIndex = (point: Point, size: number) => point.z * size + point.x
export const gridPoint = (index: number, size: number): Point => ({ x: index % size, z: Math.floor(index / size) })

export function validSize(size: unknown): size is number {
  return typeof size === 'number' && Number.isInteger(size) && size >= MIN_SIZE && size <= MAX_SIZE
}

export function decodeHeights(level: Level): Float32Array {
  return Float32Array.from(level.heights, height => height / HEIGHT_PRECISION)
}

export function parseLevel(value: unknown): Level {
  if (!value || typeof value !== 'object') throw new Error('Expected a Level object.')
  const { version, size, heights, start, goal, friction, parTime, sourceCredit } = value as Partial<Level>
  const isNumber = (item: unknown, min: number, max: number): item is number =>
    typeof item === 'number' && Number.isFinite(item) && item >= min && item <= max
  if (version !== 1 || !validSize(size)) throw new Error('Unsupported level version or grid size.')
  if (!Array.isArray(heights) || heights.length !== size * size) throw new Error('Heights must cover the square grid.')
  for (const height of heights) {
    if (!isNumber(height, 0, MAX_HEIGHT * HEIGHT_PRECISION) || !Number.isInteger(height)) {
      throw new Error('Heights must be rounded integers in range.')
    }
  }
  const isPoint = (point: Point | undefined): point is Point =>
    !!point && [point.x, point.z].every(coord => Number.isInteger(coord) && coord >= 0 && coord < size)
  if (!isPoint(start) || !isPoint(goal)) throw new Error('Start and goal must be inside the grid.')
  if (start.x === goal.x && start.z === goal.z) throw new Error('Start and goal must be different.')
  if (!isNumber(friction, 0, 5) || !isNumber(parTime, 1, 3600)) throw new Error('Invalid friction or par time.')
  if (typeof sourceCredit !== 'string' || Array.from(sourceCredit).length > 240) throw new Error('Invalid source image credit.')
  return {
    version, size, heights: heights.slice(), start: { x: start.x, z: start.z },
    goal: { x: goal.x, z: goal.z }, friction, parTime, sourceCredit,
  }
}
