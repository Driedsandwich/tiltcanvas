import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { env } from '@huggingface/transformers'
import type { DepthEstimationPipeline, ProgressInfo } from '@huggingface/transformers'
import sharp from 'sharp'
import { estimateDepth, IMAGE_SIZE_LIMIT, loadEstimator } from '../ai/depth.js'
import { createLevel, depthToHeight } from '../core/index.js'
import type { HeightOptions } from '../core/index.js'

let estimator: Promise<DepthEstimationPipeline> | undefined

export function prepareNodeDepth(progress?: (status: ProgressInfo) => void) {
  env.cacheDir = process.env.TILTCANVAS_MODEL_CACHE ?? join(homedir(), '.cache', 'tiltcanvas')
  estimator ??= loadEstimator('cpu', progress).catch(error => {
    estimator = undefined
    throw error
  })
  return estimator
}

export async function imageToLevel(path: string, options: HeightOptions = {}, progress?: (status: ProgressInfo) => void) {
  const input = await stat(path)
  if (!input.isFile() || input.size > 32_000_000) throw new Error('Expected a local image file under 32 MB.')
  const image = sharp(await readFile(path), { limitInputPixels: 32_000_000 })
  const { format } = await image.metadata()
  if (format !== 'png' && format !== 'jpeg') throw new Error('Expected a local PNG or JPEG.')
  const { data, info } = await image.rotate().resize(IMAGE_SIZE_LIMIT, IMAGE_SIZE_LIMIT, {
    fit: 'inside', withoutEnlargement: true,
  }).flatten({ background: '#171c21' }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })

  const model = await prepareNodeDepth(progress)
  const started = performance.now()
  const depth = await estimateDepth(model, data, info.width, info.height, 3)
  const inferenceMs = performance.now() - started
  const height = depthToHeight(depth.values, depth.width, depth.height, options)
  const result = createLevel(height, 'Local image')
  return { ...result, inferenceMs }
}
