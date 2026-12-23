import { env } from '@huggingface/transformers'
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

// Serve the ONNX Runtime files from this site. Transformers.js picks the build for the browser
// (the plain one for older Safari) but points at a public CDN by default.
const runtimes = {
  asyncify: {
    mjs: new URL('../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs', import.meta.url).href,
    wasm: new URL('../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm', import.meta.url).href,
  },
  plain: {
    mjs: new URL('../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs', import.meta.url).href,
    wasm: new URL('../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', import.meta.url).href,
  },
}
const wasm = env.backends.onnx.wasm!
wasm.wasmPaths = JSON.stringify(wasm.wasmPaths ?? '').includes('asyncify') ? runtimes.asyncify : runtimes.plain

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
