import { describe, expect, it } from 'vitest'
import {
  CLIMB_LIMIT, EASY_CLIMB_LIMIT, HEIGHT_PRECISION, createLevel, decodeHeights, depthToHeight,
  isSolvable, parseLevel, placeStartGoal, repairLevel,
} from '../src/core/index.js'
import type { Level, Point } from '../src/core/index.js'

function grid(rows: number[][], start: Point = { x: 0, z: 0 }, goal: Point = { x: rows.length - 1, z: rows.length - 1 }): Level {
  return {
    version: 1, size: rows.length, heights: rows.flat().map(height => Math.round(height * HEIGHT_PRECISION)),
    start, goal, friction: 0.65, parTime: 18, sourceCredit: 'Original test grid',
  }
}

const barrier = () => grid([
  [0, 1, 0, 0],
  [0, 1, 0, 0],
  [0, 1, 0, 0],
  [0, 1, 0, 0],
])

describe('depth to height', () => {
  it('resamples to 128 × 128 by default', () => {
    expect(depthToHeight(new Float32Array([0, 1, 2, 3]), 2, 2)).toHaveLength(128 * 128)
  })

  it('bilinearly interpolates a rectangular depth image', () => {
    const result = depthToHeight(new Float32Array([0, 2, 4, 4, 6, 8]), 3, 2, { size: 3, smoothing: 0, heightScale: 1 })
    expect(Array.from(result)).toEqual([0, 0.25, 0.5, 0.25, 0.5, 0.75, 0.5, 0.75, 1])
  })

  it('maps arbitrary depths to the requested height span', () => {
    const height = depthToHeight(new Float32Array([-115, -110, -103, -100]), 2, 2, { size: 7, heightScale: 0.75 })
    expect(Math.min(...height)).toBe(0)
    expect(Math.max(...height)).toBeCloseTo(0.75)
  })

  it('inverts a nonflat field', () => {
    const input = new Float32Array([-3, 2, 8, 10])
    const options = { size: 8, heightScale: 1 }
    const normal = depthToHeight(input, 2, 2, options)
    const inverted = depthToHeight(input, 2, 2, { ...options, invert: true })
    expect(Array.from(inverted).every((value, i) => Math.abs(value + normal[i] - 1) < 0.00001)).toBe(true)
  })

  it('keeps a constant field flat', () => {
    expect(depthToHeight(new Float32Array([25]), 1, 1, { size: 5 }).every(value => value === 0)).toBe(true)
  })

  it('supports a zero height scale', () => {
    expect(depthToHeight(new Float32Array([0, 1]), 2, 1, { size: 5, heightScale: 0 }).every(value => value === 0)).toBe(true)
  })

  it('clips an extreme spike before normalizing', () => {
    const input = Float32Array.from({ length: 400 }, (_, i) => i / 400)
    input[240] = 8000
    const output = depthToHeight(input, 20, 20, { size: 20, smoothing: 0, heightScale: 1 })
    expect(output[240]).toBe(1)
    expect(output[200]).toBeCloseTo(0.5, 1)
  })

  it('smooths a hard step in the source', () => {
    const input = Float32Array.from({ length: 81 }, (_, i) => i % 9 < 4 ? 0 : 1)
    const output = depthToHeight(input, 9, 9, { size: 9, smoothing: 1.4, heightScale: 1 })
    expect(output[39]).toBeGreaterThan(0.25)
    expect(output[40]).toBeLessThan(0.8)
  })

  it('handles non-finite depth samples', () => {
    const height = depthToHeight(new Float32Array([0, Infinity, NaN, 1]), 2, 2, { size: 8 })
    expect(height.every(Number.isFinite)).toBe(true)
  })

  it('rejects malformed inputs and invalid sizes', () => {
    expect(() => depthToHeight(new Float32Array([0]), 2, 1)).toThrow(RangeError)
    expect(() => depthToHeight(new Float32Array([0]), 1, 1, { size: 257 })).toThrow(RangeError)
  })
})

describe('start and goal placement', () => {
  const size = 24
  const height = Float32Array.from({ length: size * size }, (_, i) => {
    const x = i % size
    return x < 8 ? 0.25 : x > 15 ? 0.02 : 0.135
  })

  it('is deterministic across runs', () => {
    expect(placeStartGoal(height)).toEqual(placeStartGoal(height.slice()))
  })

  it('chooses a high plateau and a low basin far apart', () => {
    const { start, goal } = placeStartGoal(height)
    expect(height[start.z * size + start.x]).toBeCloseTo(0.25)
    expect(height[goal.z * size + goal.x]).toBeCloseTo(0.02)
    expect(Math.hypot(start.x - goal.x, start.z - goal.z)).toBeGreaterThan(size * 0.55)
  })

  it('uses different cells on small flat images', () => {
    const { start, goal } = placeStartGoal(new Float32Array(4))
    expect(start).not.toEqual(goal)
  })

  it('rejects a nonsquare map', () => {
    expect(() => placeStartGoal(new Float32Array(5))).toThrow(RangeError)
  })
})

describe('directed route search and repair', () => {
  it('returns a shortest contiguous four-neighbor route on flat terrain', () => {
    const level = grid(Array.from({ length: 5 }, () => Array(5).fill(0)))
    const result = isSolvable(level)
    expect(result.solvable).toBe(true)
    expect(result.path).toHaveLength(9)
    expect(result.path.at(0)).toEqual(level.start)
    expect(result.path.at(-1)).toEqual(level.goal)
    for (let i = 1; i < result.path.length; i++) {
      const before = result.path[i - 1]
      const after = result.path[i]
      expect(Math.abs(before.x - after.x) + Math.abs(before.z - after.z)).toBe(1)
    }
  })

  it('allows steep descent and blocks the reverse climb', () => {
    const level = grid([[1, 0], [1, 0]])
    expect(isSolvable(level).solvable).toBe(true)
    expect(isSolvable({ ...level, start: level.goal, goal: level.start }).solvable).toBe(false)
  })

  it('uses slope in board units at different grid sizes', () => {
    for (const size of [3, 20, 128]) {
      const level = grid(Array.from({ length: size }, () => Array.from({ length: size }, (_, x) => x / (size - 1) * 0.33)))
      expect(isSolvable(level, CLIMB_LIMIT).solvable).toBe(true)
      expect(isSolvable(level, EASY_CLIMB_LIMIT).solvable).toBe(false)
    }
  })

  it('finds a detour around a steep obstacle', () => {
    const level = grid([[0, 1, 0], [0, 1, 0], [0, 0, 0]], { x: 0, z: 0 }, { x: 2, z: 0 })
    expect(isSolvable(level).path).toHaveLength(7)
  })

  it('reports an empty path through a solid ridge', () => {
    expect(isSolvable(barrier())).toEqual({ solvable: false, path: [] })
  })

  it('carves a ridge and reports verified changes', () => {
    const level = barrier()
    const before = [...level.heights]
    const result = repairLevel(level)
    expect(result.solvable).toBe(true)
    expect(result.changedCells).toBe(result.level.heights.filter((value, i) => value !== before[i]).length)
    expect(result.changedCells).toBeGreaterThan(0)
    expect(result.maxChange).toBeGreaterThan(0)
    expect(level.heights).toEqual(before)
    expect(result.path).toEqual(isSolvable(result.level).path)
  })

  it('carves through a mixed ridge and ravine without building up the terrain', () => {
    const level = grid(Array.from({ length: 7 }, () => [0.6, 0, 1, 0.8, 1, 0, 0.3]))
    const result = repairLevel(level, EASY_CLIMB_LIMIT)
    expect(result.solvable).toBe(true)
    expect(result.changedCells).toBeGreaterThan(0)
    expect(result.level.heights.every((height, cell) => height <= level.heights[cell])).toBe(true)
  })

  it('repairs a trapped low start at the stricter easy limit', () => {
    const level = grid([[1, 1, 0], [1, 0, 1], [1, 1, 1]], { x: 1, z: 1 }, { x: 2, z: 0 })
    expect(isSolvable(level, EASY_CLIMB_LIMIT).solvable).toBe(false)
    const repaired = repairLevel(level, EASY_CLIMB_LIMIT)
    expect(isSolvable(repaired.level, EASY_CLIMB_LIMIT).solvable).toBe(true)
  })

  it('verifies a repair with no allowed ascent', () => {
    const level = grid([[0, 1], [1, 1]])
    expect(repairLevel(level, 0).solvable).toBe(true)
  })

  it('does not modify an already solvable level', () => {
    const level = grid([[0, 0], [0, 0]])
    const result = repairLevel(level)
    expect(result.level).toBe(level)
    expect(result.changedCells).toBe(0)
  })

  it('produces a quantized, playable level with par time and credit', () => {
    const result = createLevel(depthToHeight(new Float32Array([2, 1, 6, 5]), 2, 2), 'Original image')
    expect(parseLevel(result.level)).toEqual(result.level)
    expect(decodeHeights(result.level)).toHaveLength(128 * 128)
    expect(result.level.parTime).toBeGreaterThanOrEqual(12)
    expect(result.level.sourceCredit).toBe('Original image')
    expect(result.solvable).toBe(true)
  })
})
