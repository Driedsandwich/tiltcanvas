import { readFile } from 'node:fs/promises'
import { defineConfig } from 'vitest/config'

const staticText: Record<string, string> = {
  'llms.txt': 'llms.txt',
  'README.md': 'README.md',
  'schema/level.schema.json': 'schema/level.schema.json',
  'LICENSE': 'LICENSE',
  'licenses/three.txt': 'node_modules/three/LICENSE',
  'licenses/fflate.txt': 'node_modules/fflate/LICENSE',
  'licenses/transformers.txt': 'node_modules/@huggingface/transformers/LICENSE',
  'licenses/huggingface-tokenizers.txt': 'node_modules/@huggingface/tokenizers/LICENSE',
  'licenses/huggingface-jinja.txt': 'node_modules/@huggingface/jinja/LICENSE',
  'licenses/onnxruntime.txt': 'third-party/onnxruntime.LICENSE',
  'licenses/onnxruntime-notices.txt': 'third-party/onnxruntime.NOTICES.txt',
}

export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 800 },
  plugins: [{
    name: 'tiltcanvas-static-text',
    apply: 'build',
    async generateBundle() {
      for (const [fileName, path] of Object.entries(staticText)) {
        const source = await readFile(new URL(path, import.meta.url))
        this.emitFile({ type: 'asset', fileName, source })
      }
    },
  }],
  test: { testTimeout: 180_000, maxWorkers: 2 },
})
