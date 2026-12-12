import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Ajv } from 'ajv'
import { expect, it } from 'vitest'
import { isSolvable } from '../src/core/index.js'

it.skipIf(process.env.TILTCANVAS_SKIP_MODEL === '1')('runs real q8 depth inference on Mountain dusk and validates the level', async () => {
  const { imageToLevel, prepareNodeDepth } = await import('../src/node/image.js')
  const started = performance.now()
  await prepareNodeDepth()
  const loadMs = performance.now() - started
  const sample = fileURLToPath(new URL('../public/samples/mountain.png', import.meta.url))
  const result = await imageToLevel(sample)
  const schema = JSON.parse(readFileSync(new URL('../schema/level.schema.json', import.meta.url), 'utf8'))
  const validate = new Ajv().compile(schema)
  expect(validate(result.level), JSON.stringify(validate.errors)).toBe(true)
  expect(result.level.size).toBe(128)
  expect(new Set(result.level.heights).size).toBeGreaterThan(100)
  expect(result.solvable).toBe(true)
  expect(isSolvable(result.level).path).toEqual(result.path)
  console.info(`Real q8 model: session ready in ${(loadMs / 1000).toFixed(2)} s, inference ${(result.inferenceMs / 1000).toFixed(2)} s, path ${result.path.length} cells.`)
})
