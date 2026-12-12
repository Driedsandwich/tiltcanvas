#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { isSolvable, parseLevel, repairLevel, validSize } from '../lib/core/index.js'

const usage = 'Usage: tiltcanvas level <image.png|jpg> -o level.json [--size 128] [--invert]\n       tiltcanvas check level.json'

function describe(result) {
  if (!result.solvable) return 'Unsolvable after repair.'
  const prefix = result.changedCells
    ? `Repaired: carved a channel (${result.changedCells} cells, max change ${result.maxChange.toFixed(4)})`
    : 'Solvable'
  return `${prefix} (path length ${result.path.length})`
}

async function main() {
  const [command, ...args] = process.argv.slice(2)
  if (command === '--help' || command === '-h' || command === undefined) {
    console.log(usage)
    return
  }
  if (command === 'check' && args.length === 1) {
    const level = parseLevel(JSON.parse(await readFile(args[0], 'utf8')))
    const solution = isSolvable(level)
    const result = solution.solvable ? solution : repairLevel(level)
    console.log(describe(result))
    process.exitCode = result.solvable ? 0 : 2
    return
  }
  if (command !== 'level') throw new Error(usage)
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: {
      out: { type: 'string', short: 'o' },
      size: { type: 'string', default: '128' },
      invert: { type: 'boolean' },
    },
  })
  const size = Number(values.size)
  if (positionals.length !== 1 || !values.out || !validSize(size)) throw new Error(usage)
  const { imageToLevel } = await import('../lib/node/image.js')
  let lastMilestone = -1
  const result = await imageToLevel(positionals[0], { size, invert: values.invert }, info => {
    if (info.status !== 'progress' || !info.file.endsWith('.onnx')) return
    const milestone = Math.min(4, Math.floor(info.progress / 25))
    if (milestone <= lastMilestone) return
    console.error(`Model weights ${milestone * 25}%`)
    lastMilestone = milestone
  })
  console.error(`Inference ${(result.inferenceMs / 1000).toFixed(2)} s. ${describe(result)}`)
  if (!result.solvable) {
    process.exitCode = 2
    return
  }
  await writeFile(values.out, JSON.stringify(result.level) + '\n')
}

try { await main() } catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
