import type { DepthEstimationPipeline } from '@huggingface/transformers'
import { configureBrowserDepth, estimateDepth, loadEstimator } from './depth.js'

type Device = 'wasm' | 'webgpu'
interface Job {
  id: number
  pixels: Uint8ClampedArray
  width: number
  height: number
}

const worker = self as unknown as {
  onmessage: ((event: MessageEvent<Job>) => void) | null
  postMessage: (message: unknown, transfer?: Transferable[]) => void
}
configureBrowserDepth()
let estimator: DepthEstimationPipeline | undefined
let backend: Device | undefined

async function run(job: Job, device: Device) {
  if (backend !== device || !estimator) {
    worker.postMessage({ id: job.id, type: 'backend', device })
    estimator = await loadEstimator(device, info => worker.postMessage({ id: job.id, type: 'progress', info }))
    backend = device
  }
  worker.postMessage({ id: job.id, type: 'running', device })
  return estimateDepth(estimator, job.pixels, job.width, job.height, 4)
}

worker.onmessage = async ({ data: job }) => {
  try {
    let useGpu = backend === 'webgpu'
    if (!backend && 'gpu' in navigator && navigator.gpu) {
      try {
        const adapter = await navigator.gpu.requestAdapter()
        useGpu = !!adapter && !adapter.info?.isFallbackAdapter
      } catch {
        useGpu = false
      }
    }
    let result
    if (useGpu) {
      try {
        result = await run(job, 'webgpu')
      } catch {
        if (estimator) await estimator.dispose().catch(() => undefined)
        estimator = undefined
        result = await run(job, 'wasm')
      }
    } else {
      result = await run(job, 'wasm')
    }
    worker.postMessage({ id: job.id, type: 'done', result, device: backend }, [result.values.buffer])
  } catch (error) {
    worker.postMessage({ id: job.id, type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
