import { clamp, validSize } from './level.js'
import type { Point } from './level.js'

export interface HeightOptions {
  size?: number
  invert?: boolean
  heightScale?: number
  smoothing?: number
}

function resample(depth: Float32Array, width: number, height: number, size: number) {
  const output = new Float32Array(size * size)
  const finite = (index: number) => Number.isFinite(depth[index]) ? depth[index] : undefined
  for (let z = 0; z < size; z++) {
    const y = z / (size - 1) * (height - 1)
    const y0 = Math.floor(y)
    const y1 = Math.min(y0 + 1, height - 1)
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1) * (width - 1)
      const x0 = Math.floor(u)
      const x1 = Math.min(x0 + 1, width - 1)
      const a = finite(y0 * width + x0)
      const b = finite(y0 * width + x1)
      const c = finite(y1 * width + x0)
      const d = finite(y1 * width + x1)
      const fallback = a ?? b ?? c ?? d ?? 0
      const fx = u - x0
      const fz = y - y0
      const top = (a ?? fallback) * (1 - fx) + (b ?? fallback) * fx
      const bottom = (c ?? fallback) * (1 - fx) + (d ?? fallback) * fx
      output[z * size + x] = top * (1 - fz) + bottom * fz
    }
  }
  return output
}

function blur(values: Float32Array, size: number, sigma: number) {
  if (sigma === 0) return values
  const radius = Math.ceil(sigma * 3)
  const kernel = Float32Array.from({ length: radius * 2 + 1 }, (_, i) => {
    const offset = i - radius
    return Math.exp(-0.5 * (offset / sigma) ** 2)
  })
  const sum = kernel.reduce((total, weight) => total + weight, 0)
  const horizontal = new Float32Array(values.length)
  const output = new Float32Array(values.length)
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      let value = 0
      for (let offset = -radius; offset <= radius; offset++) {
        value += values[z * size + clamp(x + offset, 0, size - 1)] * kernel[offset + radius]
      }
      horizontal[z * size + x] = value / sum
    }
  }
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      let value = 0
      for (let offset = -radius; offset <= radius; offset++) {
        value += horizontal[clamp(z + offset, 0, size - 1) * size + x] * kernel[offset + radius]
      }
      output[z * size + x] = value / sum
    }
  }
  return output
}

export function depthToHeight(depth: Float32Array, width: number, height: number, options: HeightOptions = {}): Float32Array {
  const { size = 128, invert = false, heightScale = 0.28, smoothing = 1.6 } = options
  if (!validSize(size) || !Number.isInteger(width) || !Number.isInteger(height) ||
      width < 1 || height < 1 || depth.length !== width * height ||
      !Number.isFinite(heightScale) || heightScale < 0 || heightScale > 4 ||
      !Number.isFinite(smoothing) || smoothing < 0 || smoothing > 12) {
    throw new RangeError('Invalid depth dimensions or height options.')
  }
  const values = resample(depth, width, height, size)
  const sorted = values.slice().sort()
  const low = sorted[Math.floor((sorted.length - 1) * 0.015)]
  const high = sorted[Math.ceil((sorted.length - 1) * 0.985)]
  if (high === low) return new Float32Array(values.length)
  for (let i = 0; i < values.length; i++) {
    const normalized = clamp((values[i] - low) / (high - low), 0, 1)
    values[i] = invert ? 1 - normalized : normalized
  }
  const smoothed = blur(values, size, smoothing)
  let min = Infinity
  let max = -Infinity
  for (const value of smoothed) {
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  if (max === min) return new Float32Array(smoothed.length)
  return smoothed.map(value => heightScale * (value - min) / (max - min))
}

interface Candidate extends Point {
  elevation: number
  range: number
  high: boolean
  low: boolean
}

export function placeStartGoal(height: Float32Array): { start: Point; goal: Point } {
  const size = Math.sqrt(height.length)
  if (!validSize(size)) throw new RangeError('Expected a square height grid.')
  const margin = Math.min(Math.floor((size - 2) / 3), Math.max(1, Math.round(size * 0.1)))
  const radius = Math.max(1, Math.round(size * 0.025))
  const width = size - 2 * margin
  const minDistance = (width - 1) * 0.56
  const candidates: Candidate[] = []
  for (let z = margin; z < size - margin; z++) {
    for (let x = margin; x < size - margin; x++) {
      const elevation = height[z * size + x]
      let min = elevation
      let max = elevation
      for (let dz = -radius; dz <= radius; dz += radius) {
        for (let dx = -radius; dx <= radius; dx += radius) {
          const value = height[clamp(z + dz, 0, size - 1) * size + clamp(x + dx, 0, size - 1)]
          min = Math.min(min, value)
          max = Math.max(max, value)
        }
      }
      candidates.push({ x, z, elevation, range: max - min, high: elevation >= max - 0.005, low: elevation <= min + 0.005 })
    }
  }
  const highScore = (point: Candidate) => point.elevation - point.range * 0.65 + (point.high ? 0.009 : 0)
  const start = candidates.reduce((best, point) => highScore(point) > highScore(best) ? point : best)
  const distance = (point: Point) => Math.hypot(point.x - start.x, point.z - start.z)
  const distant = candidates.filter(point => distance(point) >= minDistance)
  const below = distant.filter(point => point.elevation <= start.elevation)
  const goalScore = (point: Candidate) =>
    point.elevation + point.range * 0.3 - distance(point) / size * 0.06 - (point.low ? 0.009 : 0)
  const goal = (below.length ? below : distant).reduce((best, point) =>
    goalScore(point) < goalScore(best) ? point : best)
  return { start: { x: start.x, z: start.z }, goal: { x: goal.x, z: goal.z } }
}
