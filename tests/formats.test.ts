import { readFileSync } from 'node:fs'
import { Ajv } from 'ajv'
import { describe, expect, it } from 'vitest'
import { createLevel, decodeLevelHash, depthToHeight, encodeLevelHash, parseLevel } from '../src/core/index.js'

const schema = JSON.parse(readFileSync(new URL('../schema/level.schema.json', import.meta.url), 'utf8'))
const validate = new Ajv().compile(schema)
const level = createLevel(depthToHeight(new Float32Array([0.3, 0.1, 0.8, 0]), 2, 2), '月の山 🏔️').level

describe('schema and shared links', () => {
  it('validates a generated JSON level against the schema', () => {
    expect(validate(JSON.parse(JSON.stringify(level))), JSON.stringify(validate.errors)).toBe(true)
  })

  it('rejects a bad schema version and fractional height', () => {
    expect(validate({ ...level, version: 2 })).toBe(false)
    expect(validate({ ...level, heights: [0, 0, 0, 0.5] })).toBe(false)
  })

  it('checks size squared and coordinate bounds when parsing', () => {
    expect(() => parseLevel({ ...level, heights: [0, 0, 0, 0] })).toThrow('square grid')
    expect(() => parseLevel({ ...level, goal: { x: level.size, z: 0 } })).toThrow('inside the grid')
    expect(() => parseLevel({ ...level, goal: level.start })).toThrow('different')
  })

  it('round trips a generated level with Unicode credit', () => {
    expect(decodeLevelHash(encodeLevelHash(level))).toEqual(level)
  })

  it('uses compressed URL-safe data in the fragment', () => {
    const hash = encodeLevelHash(level)
    expect(hash).toMatch(/^#level=[\w-]+$/)
    expect(hash.length).toBeLessThan(JSON.stringify(level).length / 2)
  })

  it('ignores unrelated fragments', () => {
    expect(decodeLevelHash('#controls')).toBeNull()
  })

  it('rejects invalid and oversized fragments', () => {
    expect(() => decodeLevelHash('#level=%zz')).toThrow()
    expect(() => decodeLevelHash('#level=' + 'a'.repeat(500_001))).toThrow()
  })
})
