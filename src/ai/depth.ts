import { env, pipeline, RawImage } from '@huggingface/transformers'
import type { DepthEstimationPipeline, ProgressInfo } from '@huggingface/transformers'

export const MODEL_ID = 'onnx-community/depth-anything-v2-small'
export const MODEL_REVISION = '4472b7362082ad9968fee890ca0f1e5aca36b93d'
export const IMAGE_SIZE_LIMIT = 1024

export interface DepthResult {
  values: Float32Array<ArrayBuffer>
  width: number
  height: number
}

export function configureBrowserDepth() {
  env.allowLocalModels = false
  env.useBrowserCache = typeof caches !== 'undefined'
  if (env.backends.onnx.wasm) env.backends.onnx.wasm.numThreads = 1
}

export function loadEstimator(device: 'cpu' | 'wasm' | 'webgpu', onProgress?: (info: ProgressInfo) => void) {
  return pipeline('depth-estimation', MODEL_ID, {
    revision: MODEL_REVISION, dtype: 'q8', device, progress_callback: onProgress,
  })
}

export async function estimateDepth(
  estimator: DepthEstimationPipeline, pixels: Uint8Array | Uint8ClampedArray, width: number, height: number, channels: 3 | 4,
): Promise<DepthResult> {
  const result = await estimator(new RawImage(pixels, width, height, channels))
  const [rows, columns] = result.predicted_depth.dims.slice(-2)
  return { values: Float32Array.from(result.predicted_depth.data as Float32Array), width: columns, height: rows }
}
