import { clamp, decodeHeights } from './level.js'
import type { Level, Point } from './level.js'

export interface Terrain {
  size: number
  heights: Float32Array
  friction: number
}

export interface Ball {
  x: number
  z: number
  y: number
  vx: number
  vz: number
  fallen: boolean
}

export interface PhysicsOptions {
  boundary?: 'walls' | 'open'
  easy?: boolean
}

export const BALL_RADIUS = 0.014
export const GOAL_RADIUS = 0.032

export function terrainFromLevel(level: Level): Terrain {
  return { size: level.size, heights: decodeHeights(level), friction: level.friction }
}

export function sampleSurface(terrain: Terrain, x: number, z: number) {
  const { size, heights } = terrain
  const cells = size - 1
  const gx = clamp(x, 0, 1) * cells
  const gz = clamp(z, 0, 1) * cells
  let column = Math.min(cells - 1, Math.floor(gx))
  let row = Math.min(cells - 1, Math.floor(gz))
  const cell = row * size + column
  const fx = gx - column
  const fz = gz - row
  const a = heights[cell]
  const b = heights[cell + 1]
  const c = heights[cell + size]
  const d = heights[cell + size + 1]
  const top = a + (b - a) * fx
  const bottom = c + (d - c) * fx
  let dx = (b - a) * (1 - fz) + (d - c) * fz
  let dz = bottom - top

  // At grid seams average the two tangents to avoid bias at symmetric resting points.
  if (fx === 0 && column > 0) {
    column--
    const left = row * size + column
    dx = (dx + (a - heights[left]) * (1 - fz) + (c - heights[left + size]) * fz) * 0.5
  }
  if (fz === 0 && row > 0) {
    row--
    const above = row * size + (cell % size)
    dz = (dz + (a - heights[above]) * (1 - fx) + (b - heights[above + 1]) * fx) * 0.5
  }
  return { y: top + (bottom - top) * fz, dx: dx * cells, dz: dz * cells }
}

export function spawnBall(terrain: Terrain, point: Point): Ball {
  const x = clamp(point.x / (terrain.size - 1), BALL_RADIUS, 1 - BALL_RADIUS)
  const z = clamp(point.z / (terrain.size - 1), BALL_RADIUS, 1 - BALL_RADIUS)
  return { x, z, y: sampleSurface(terrain, x, z).y + BALL_RADIUS, vx: 0, vz: 0, fallen: false }
}

export function stepBall(ball: Ball, terrain: Terrain, tilt: Point, dt: number, options: PhysicsOptions = {}): Ball {
  if (ball.fallen || !Number.isFinite(dt) || dt <= 0) return ball
  const duration = Math.min(dt, 0.1)
  const steps = Math.ceil(duration * 120)
  const step = duration / steps
  const gravity = 2.7
  const tiltForce = options.easy ? 0.57 : 0.65
  const tiltLength = Math.max(1, Math.hypot(tilt.x, tilt.z))
  const vxTilt = tilt.x / tiltLength * tiltForce * gravity
  const vzTilt = tilt.z / tiltLength * tiltForce * gravity
  const friction = terrain.friction + (options.easy ? 0.75 : 0)
  const damping = Math.exp(-friction * step)
  const maxSpeed = options.easy ? 0.4 : 0.7
  let { x, z, vx, vz } = ball

  for (let i = 0; i < steps; i++) {
    const { dx, dz } = sampleSurface(terrain, x, z)
    const projection = (vxTilt * dx + vzTilt * dz + gravity) / (1 + dx * dx + dz * dz)
    vx = (vx + (vxTilt - projection * dx) * step) * damping
    vz = (vz + (vzTilt - projection * dz) * step) * damping
    const speed = Math.hypot(vx, vz)
    if (speed > maxSpeed) {
      vx *= maxSpeed / speed
      vz *= maxSpeed / speed
    }
    x += vx * step
    z += vz * step
    if (options.boundary === 'open') {
      if (x < 0 || x > 1 || z < 0 || z > 1) return { x, z, y: ball.y, vx, vz, fallen: true }
    } else {
      const low = BALL_RADIUS
      const high = 1 - BALL_RADIUS
      if (x < low || x > high) { x = clamp(x, low, high); vx = 0 }
      if (z < low || z > high) { z = clamp(z, low, high); vz = 0 }
    }
  }
  return { x, z, y: sampleSurface(terrain, x, z).y + BALL_RADIUS, vx, vz, fallen: false }
}
