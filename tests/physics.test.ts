import { describe, expect, it } from 'vitest'
import { BALL_RADIUS, sampleSurface, spawnBall, stepBall } from '../src/core/index.js'
import type { Ball, Point, Terrain } from '../src/core/index.js'

const idle = { x: 0, z: 0 }
const tiltRight = { x: 1, z: 0 }
const field = (size: number, fn: (x: number, z: number) => number, friction = 0.65): Terrain => ({
  size, friction,
  heights: Float32Array.from({ length: size * size }, (_, i) => fn(i % size / (size - 1), Math.floor(i / size) / (size - 1))),
})
const flat = field(9, () => 0)
const bowl = field(21, (x, z) => 0.55 * ((x - 0.5) ** 2 + (z - 0.5) ** 2), 1.2)
function simulate(ball: Ball, terrain: Terrain, tilt: Point, seconds: number, fps = 60, boundary: 'walls' | 'open' = 'walls') {
  for (let i = 0; i < seconds * fps; i++) ball = stepBall(ball, terrain, tilt, 1 / fps, { boundary })
  return ball
}

describe('2.5D physics', () => {
  it('samples height and gradient from a bilinear patch', () => {
    const terrain = { size: 2, heights: new Float32Array([0, 1, 1, 4]), friction: 0.8 }
    expect(sampleSurface(terrain, 0.25, 0.75)).toEqual({ y: 1.375, dx: 2.5, dz: 1.5 })
  })

  it('rests at the exact center of a symmetric bowl', () => {
    const center = spawnBall(bowl, { x: 10, z: 10 })
    const result = simulate(center, bowl, idle, 5)
    expect(result.x).toBeCloseTo(center.x, 7)
    expect(result.z).toBeCloseTo(center.z, 7)
    expect(result.y).toBeCloseTo(BALL_RADIUS, 7)
  })

  it('settles into the bowl after a small release uphill', () => {
    const result = simulate(spawnBall(bowl, { x: 6, z: 13 }), bowl, idle, 9)
    expect(Math.hypot(result.x - 0.5, result.z - 0.5)).toBeLessThan(0.026)
    expect(Math.hypot(result.vx, result.vz)).toBeLessThan(0.033)
  })

  it('rolls downhill without tilt', () => {
    const terrain = field(9, x => 0.28 * (1 - x))
    const start = spawnBall(terrain, { x: 3, z: 4 })
    const result = simulate(start, terrain, idle, 0.5)
    expect(result.x).toBeGreaterThan(start.x + 0.05)
    expect(result.z).toBeCloseTo(start.z)
    expect(result.y).toBeLessThan(start.y)
  })

  it('climbs a gentle slope with full tilt', () => {
    const terrain = field(9, x => 0.3 * x)
    const start = spawnBall(terrain, { x: 2, z: 4 })
    const result = simulate(start, terrain, tiltRight, 0.5)
    expect(result.x).toBeGreaterThan(start.x + 0.07)
    expect(result.y).toBeGreaterThan(start.y)
  })

  it('fails to climb a steep slope at full tilt', () => {
    const terrain = field(9, x => x)
    const start = spawnBall(terrain, { x: 3, z: 4 })
    expect(simulate(start, terrain, tiltRight, 0.5).x).toBeLessThan(start.x)
  })

  it('stops the normal velocity against a wall', () => {
    const start = spawnBall(flat, { x: 4, z: 4 })
    const wall = simulate(start, flat, tiltRight, 2)
    expect(wall.x).toBe(1 - BALL_RADIUS)
    expect(wall.vx).toBe(0)
    expect(wall.fallen).toBe(false)
  })

  it('allows motion along a wall', () => {
    const start = { ...spawnBall(flat, { x: 8, z: 4 }), vz: 0.3 }
    const wall = simulate(start, flat, tiltRight, 0.5)
    expect(wall.x).toBe(1 - BALL_RADIUS)
    expect(wall.z).toBeGreaterThan(start.z)
  })

  it('detects falling over an open edge', () => {
    const start = spawnBall(flat, { x: 4, z: 4 })
    const fallen = simulate(start, flat, tiltRight, 2, 60, 'open')
    expect(fallen.fallen).toBe(true)
    expect(fallen.x).toBeGreaterThan(1)
    expect(stepBall(fallen, flat, idle, 1 / 60)).toBe(fallen)
  })

  it('damps rolling speed with friction', () => {
    const start = { ...spawnBall(flat, { x: 3, z: 4 }), vx: 0.38 }
    const coast = simulate(start, { ...flat, friction: 0 }, idle, 0.5)
    const damped = simulate(start, { ...flat, friction: 2 }, idle, 0.5)
    expect(damped.vx).toBeLessThan(coast.vx)
    expect(damped.x).toBeLessThan(coast.x)
  })

  it('produces consistent state at 30 and 60 fps', () => {
    const start = spawnBall(flat, { x: 1, z: 4 })
    const thirty = simulate(start, flat, tiltRight, 0.5, 30)
    const sixty = simulate(start, flat, tiltRight, 0.5, 60)
    expect(thirty.x).toBeCloseTo(sixty.x, 7)
    expect(thirty.vx).toBeCloseTo(sixty.vx, 7)
  })

  it('does not jump across the board on a stalled frame', () => {
    const start = spawnBall(flat, { x: 1, z: 4 })
    const result = stepBall(start, flat, tiltRight, 20)
    expect(result.x - start.x).toBeLessThan(0.02)
    expect(stepBall(start, flat, tiltRight, -1)).toBe(start)
  })

  it('caps the speed more tightly in easy mode', () => {
    const start = spawnBall(flat, { x: 1, z: 4 })
    const normal = stepBall({ ...start, vx: 0.69 }, flat, tiltRight, 0.05)
    const easy = stepBall({ ...start, vx: 0.69 }, flat, tiltRight, 0.05, { easy: true })
    expect(easy.vx).toBeLessThan(normal.vx)
    expect(easy.vx).toBeLessThanOrEqual(0.4)
  })
})
