import { placeStartGoal } from './height.js'
import { clamp, gridIndex, gridPoint, HEIGHT_PRECISION, MAX_HEIGHT, validSize } from './level.js'
import type { Level, Point } from './level.js'

export const CLIMB_LIMIT = 0.42
export const EASY_CLIMB_LIMIT = 0.24

export type Solution = { solvable: boolean; path: Point[] }
export type RepairResult = Solution & { level: Level; changedCells: number; maxChange: number }

function forNeighbors(index: number, size: number, visit: (next: number) => void) {
  const x = index % size
  if (x > 0) visit(index - 1)
  if (x < size - 1) visit(index + 1)
  if (index >= size) visit(index - size)
  if (index < size * (size - 1)) visit(index + size)
}

function collectPath(parent: Int32Array, end: number) {
  const path: number[] = []
  for (let index = end; index !== -1; index = parent[index]) path.push(index)
  return path.reverse()
}

function climbSteps(size: number, climbLimit: number) {
  if (!Number.isFinite(climbLimit) || climbLimit < 0) throw new RangeError('Invalid climb limit.')
  return Math.floor(climbLimit * HEIGHT_PRECISION / (size - 1))
}

export function isSolvable(level: Level, climbLimit = CLIMB_LIMIT): Solution {
  const { size, heights } = level
  const ascent = climbSteps(size, climbLimit)
  const start = gridIndex(level.start, size)
  const end = gridIndex(level.goal, size)
  const parent = new Int32Array(heights.length).fill(-2)
  const queue = new Int32Array(heights.length)
  let tail = 0
  queue[tail++] = start
  parent[start] = -1
  for (let head = 0; head < tail; head++) {
    const index = queue[head]
    if (index === end) return { solvable: true, path: collectPath(parent, end).map(i => gridPoint(i, size)) }
    forNeighbors(index, size, next => {
      if (parent[next] !== -2 || heights[next] - heights[index] > ascent) return
      parent[next] = index
      queue[tail++] = next
    })
  }
  return { solvable: false, path: [] }
}

/** Dijkstra frontier ordered by total step and excavation cost. */
class Frontier {
  private items: { index: number; cost: number }[] = []

  push(index: number, cost: number) {
    const item = { index, cost }
    let slot = this.items.length
    this.items.push(item)
    while (slot > 0) {
      const parent = (slot - 1) >> 1
      if (this.items[parent].cost <= cost) break
      this.items[slot] = this.items[parent]
      slot = parent
    }
    this.items[slot] = item
  }

  pop() {
    const first = this.items[0]
    const last = this.items.pop()
    if (!last || this.items.length === 0) return first
    let slot = 0
    for (let child = 1; child < this.items.length; child = slot * 2 + 1) {
      if (child + 1 < this.items.length && this.items[child + 1].cost < this.items[child].cost) child++
      if (last.cost <= this.items[child].cost) break
      this.items[slot] = this.items[child]
      slot = child
    }
    this.items[slot] = last
    return first
  }
}

function cheapestChannel(level: Level, ascent: number) {
  const { size, heights } = level
  const start = gridIndex(level.start, size)
  const end = gridIndex(level.goal, size)
  const parent = new Int32Array(heights.length).fill(-1)
  const costs = new Float64Array(heights.length).fill(Infinity)
  const frontier = new Frontier()
  costs[start] = 0
  frontier.push(start, 0)
  for (let entry = frontier.pop(); entry; entry = frontier.pop()) {
    const { index, cost } = entry
    if (index === end) return collectPath(parent, end)
    if (cost !== costs[index]) continue
    forNeighbors(index, size, next => {
      const rise = Math.abs(heights[next] - heights[index])
      const penalty = Math.max(0, rise - ascent) * (size - 1) / HEIGHT_PRECISION
      const newCost = cost + 1 + 5 * penalty + 2 * penalty ** 2
      if (newCost >= costs[next]) return
      costs[next] = newCost
      parent[next] = index
      frontier.push(next, newCost)
    })
  }
  return []
}

export function repairLevel(level: Level, climbLimit = CLIMB_LIMIT): RepairResult {
  const existing = isSolvable(level, climbLimit)
  if (existing.solvable) return { ...existing, level, changedCells: 0, maxChange: 0 }

  const { size, heights } = level
  const ascent = climbSteps(size, climbLimit)
  const channel = cheapestChannel(level, ascent)
  const target = new Float64Array(heights.length)
  const strength = new Float32Array(heights.length)
  const radius = Math.max(1, Math.round(size * 0.033))
  const gentleStep = Math.max(ascent > 0 ? 1 : 0, Math.floor(ascent * 0.65))
  const profile = channel.map(cell => heights[cell])
  // The two passes keep the highest profile that can be cut with this grade.
  for (let i = 1; i < profile.length; i++) profile[i] = Math.min(profile[i], profile[i - 1] + gentleStep)
  for (let i = profile.length - 2; i >= 0; i--) profile[i] = Math.min(profile[i], profile[i + 1] + gentleStep)

  // Feather the corridor shoulders. Exact centerline heights are applied afterward.
  for (let i = 0; i < channel.length; i++) {
    const { x, z } = gridPoint(channel[i], size)
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const cx = x + dx
        const cz = z + dz
        if (cx < 0 || cz < 0 || cx >= size || cz >= size) continue
        const distance = Math.hypot(dx, dz)
        const weight = clamp((radius + 0.5 - distance) / Math.max(1, radius * 0.6), 0, 1)
        const cell = cz * size + cx
        if (weight <= strength[cell]) continue
        strength[cell] = weight
        target[cell] = Math.min(heights[cell], profile[i])
      }
    }
  }
  const repaired = heights.map((height, i) => Math.round(height + (target[i] - height) * strength[i]))
  channel.forEach((cell, i) => { repaired[cell] = profile[i] })

  let changedCells = 0
  let maxChange = 0
  for (let i = 0; i < repaired.length; i++) {
    const change = Math.abs(heights[i] - repaired[i])
    if (change) changedCells++
    maxChange = Math.max(change, maxChange)
  }
  const updated = { ...level, heights: repaired }
  return { ...isSolvable(updated, climbLimit), level: updated, changedCells, maxChange: maxChange / HEIGHT_PRECISION }
}

export function createLevel(height: Float32Array, sourceCredit: string, climbLimit = CLIMB_LIMIT): RepairResult {
  const size = Math.sqrt(height.length)
  if (!validSize(size) || height.some(value => !Number.isFinite(value) || value < 0 || value > MAX_HEIGHT)) {
    throw new RangeError('Expected a square grid of normalized heights.')
  }
  const points = placeStartGoal(height)
  const level: Level = {
    ...points, version: 1, size,
    heights: Array.from(height, value => Math.round(value * HEIGHT_PRECISION)),
    friction: 0.65, parTime: 20, sourceCredit: Array.from(sourceCredit).slice(0, 240).join(''),
  }
  const result = repairLevel(level, climbLimit)
  result.level = { ...result.level, parTime: clamp(Math.round(9 + 21 * result.path.length / (size - 1)), 12, 3600) }
  return result
}
