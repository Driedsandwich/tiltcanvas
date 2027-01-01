import './style.css'
import {
  CLIMB_LIMIT, EASY_CLIMB_LIMIT, GOAL_RADIUS, createLevel, decodeLevelHash, depthToHeight,
  encodeLevelHash, repairLevel, spawnBall, stepBall, terrainFromLevel,
} from '../core/index.js'
import type { Ball, Level, Point, RepairResult, Terrain } from '../core/index.js'
import type { DepthResult } from '../ai/depth.js'
import type { ProgressInfo } from '@huggingface/transformers'
import { createControls } from './controls.js'
import { BoardView, makeDepthCanvas } from './view.js'

const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const landing = element('landing')
const studio = element('studio')
const viewport = element('viewport')
const status = element('landing-status')
const loader = element('loader')
const loadTitle = element('load-title')
const loadDetail = element('load-detail')
const progress = element<HTMLProgressElement>('progress')
const sweep = element('sweep')
const depthPreview = element('depth-preview')
const badge = element('badge')
const repairDetails = element('repair-details')
const timer = element('timer')
const par = element('par')
const title = element('level-title')
const endCard = element('end-card')
const newPicture = element<HTMLButtonElement>('new-picture')
const choose = element<HTMLButtonElement>('choose')
const file = element<HTMLInputElement>('file')
const restart = element<HTMLButtonElement>('restart')
const easy = element<HTMLInputElement>('easy')
const share = element<HTMLButtonElement>('share')
const download = element<HTMLButtonElement>('download')
const showPath = element<HTMLButtonElement>('show-path')
const showDepth = element<HTMLButtonElement>('show-depth')
const dialog = element<HTMLDialogElement>('share-dialog')
const shareUrl = element<HTMLInputElement>('share-url')
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const samples = {
  mountain: { title: 'Mountain dusk', credit: 'Mountain dusk — original TiltCanvas illustration' },
  spiral: { title: 'Spiral sketch', credit: 'Spiral sketch — original TiltCanvas illustration' },
  face: { title: 'Sunny side', credit: 'Sunny side — original TiltCanvas illustration' },
}

type Phase = 'home' | 'scan' | 'rise' | 'play' | 'won'
type WorkerMessage =
  | { id: number; type: 'backend' | 'running'; device: 'webgpu' | 'wasm' }
  | { id: number; type: 'progress'; info: ProgressInfo }
  | { id: number; type: 'done'; result: DepthResult }
  | { id: number; type: 'error'; message: string }

let phase: Phase = 'home'
let route: Point[] = []
let view: BoardView | undefined
let worker: Worker | undefined
let workerBusy = false
let selection = 0
let original: RepairResult | undefined
let active: Level | undefined
let terrain: Terrain | undefined
let ball: Ball | undefined
let depthImage: HTMLCanvasElement | undefined
let showRoute = false
let viewingDepth = false
let animation = 0
let lastFrame = 0
let raisedAt = 0
let elapsed = 0
let running = false
let depthPreviewTimeout: number | undefined
const idle: Point = { x: 0, z: 0 }
const controls = createControls(viewport, element('touch-stick'), element<HTMLButtonElement>('motion'),
  () => phase === 'play' && !dialog.open)

function enableTools(enabled: boolean) {
  for (const control of [restart, easy, share, download, showPath, showDepth]) control.disabled = !enabled
  controls.show(enabled)
}

function home(message?: string, clearHash = true) {
  selection++
  if (workerBusy) {
    worker?.terminate()
    worker = undefined
    workerBusy = false
  }
  phase = 'home'
  cancelAnimationFrame(animation)
  window.clearTimeout(depthPreviewTimeout)
  controls.reset()
  view?.dispose()
  view = undefined
  original = active = terrain = ball = depthImage = undefined
  route = []
  elapsed = 0
  running = false
  landing.hidden = false
  studio.hidden = true
  if (dialog.open) dialog.close()
  if (clearHash && location.hash) history.replaceState(null, '', location.pathname + location.search)
  status.hidden = !message
  status.textContent = message ?? ''
  choose.focus({ preventScroll: true })
}

function enterStudio(name: string) {
  title.textContent = name
  status.hidden = true
  landing.hidden = true
  studio.hidden = false
  loader.hidden = true
  sweep.hidden = true
  depthPreview.hidden = true
  endCard.hidden = true
  repairDetails.hidden = true
  badge.textContent = 'Preparing terrain'
  easy.checked = false
  showRoute = viewingDepth = false
  showPath.setAttribute('aria-pressed', 'false')
  showDepth.setAttribute('aria-pressed', 'false')
  showPath.textContent = 'Show path'
  showDepth.textContent = 'Show depth'
  timer.textContent = '0.0 s'
  par.textContent = '—'
  enableTools(false)
  view ??= new BoardView(viewport)
  lastFrame = 0
  cancelAnimationFrame(animation)
  animation = requestAnimationFrame(frame)
  newPicture.focus({ preventScroll: true })
}

function restartRun(focus = true) {
  if (!terrain || !active) return
  phase = 'play'
  endCard.hidden = true
  elapsed = 0
  running = false
  timer.textContent = '0.0 s'
  ball = spawnBall(terrain, active.start)
  controls.reset()
  if (focus) viewport.focus({ preventScroll: true })
}

function showLevel(result: RepairResult, rise: boolean, focus = true) {
  if (!result.solvable || !view || !depthImage) throw new Error('A playable route could not be made.')
  active = result.level
  terrain = terrainFromLevel(active)
  view.setLevel(terrain, active.start, active.goal, result.path, depthImage)
  route = result.path
  view.showDepth(viewingDepth)
  view.showRoute(showRoute)
  badge.textContent = result.changedCells
    ? 'Repaired: carved a channel'
    : `Solvable ✓ (path length ${result.path.length})`
  repairDetails.hidden = !result.changedCells
  repairDetails.textContent = `${result.changedCells} cells reshaped · path length ${result.path.length}`
  par.textContent = `${active.parTime} s`
  loader.hidden = sweep.hidden = true
  if (rise && !reducedMotion.matches) {
    phase = 'rise'
    view.setRise(0)
    ball = undefined
    raisedAt = performance.now()
  } else {
    restartRun(false)
    enableTools(true)
    if (focus) viewport.focus({ preventScroll: true })
  }
}

function frame(now: number) {
  if (!view || phase === 'home') return
  const dt = lastFrame ? Math.min((now - lastFrame) / 1000, 0.1) : 1 / 60
  lastFrame = now
  if (phase === 'rise') {
    const t = reducedMotion.matches ? 1 : Math.min(1, (now - raisedAt) / 1500)
    view.setRise(1 - (1 - t) ** 3)
    if (t >= 1) {
      restartRun()
      enableTools(true)
    }
  }

  const tilt = phase === 'play' && !dialog.open ? controls.read() : idle
  if (phase === 'play' && ball && terrain && active && !dialog.open) {
    if (!running) running = Math.hypot(tilt.x, tilt.z) > 0.04
    if (running) {
      elapsed += dt
      // Check each physics substep. At speed the marble can cross the entire goal in one frame.
      const steps = Math.ceil(dt * 120)
      const scale = active.size - 1
      const options = { easy: easy.checked }
      // Keep the usual end position when the frame ends inside the goal.
      let finish: Ball | undefined
      for (let i = 0; i < steps; i++) {
        ball = stepBall(ball, terrain, tilt, dt / steps, options)
        if (Math.hypot(ball.x - active.goal.x / scale, ball.z - active.goal.z / scale) <= GOAL_RADIUS) finish = ball
      }
      const display = `${elapsed.toFixed(1)} s`
      if (timer.textContent !== display) timer.textContent = display
      if (ball.fallen) restartRun()
      else if (finish) {
        ball = finish
        phase = 'won'
        const underPar = elapsed <= active.parTime
        element('end-note').textContent = underPar ? 'GOAL REACHED · UNDER PAR' : 'GOAL REACHED'
        element('end-title').textContent = `Finished in ${display}`
        endCard.hidden = false
        controls.show(false)
        element('again').focus({ preventScroll: true })
      }
    }
  }
  view.render(ball, tilt, dt, now / 1000, !reducedMotion.matches)
  animation = requestAnimationFrame(frame)
}

async function photoCanvas(blob: Blob, id: number) {
  const bitmap = await createImageBitmap(blob)
  try {
    if (id !== selection) return
    const factor = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * factor))
    canvas.height = Math.max(1, Math.round(bitmap.height * factor))
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.fillStyle = '#171c21'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    bitmap.close()
  }
}

function showRawDepth() {
  const canvas = element<HTMLCanvasElement>('depth-thumb')
  const context = canvas.getContext('2d')!
  context.drawImage(depthImage!, 0, 0, canvas.width, canvas.height)
  depthPreview.hidden = false
  depthPreviewTimeout = window.setTimeout(() => { depthPreview.hidden = true }, reducedMotion.matches ? 950 : 1550)
}

function startWorker(image: HTMLCanvasElement, id: number, credit: string) {
  worker ??= new Worker(new URL('../ai/browser.worker.ts', import.meta.url), { type: 'module' })
  workerBusy = true
  worker.onerror = () => {
    if (id !== selection) return
    workerBusy = false
    worker?.terminate()
    worker = undefined
    home('The depth worker could not start. Try the picture again.')
  }
  worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
    if (data.id !== selection) return
    if (data.type === 'backend') {
      progress.removeAttribute('value')
      loadTitle.textContent = 'Preparing depth model'
      loadDetail.textContent = data.device === 'wasm' ? 'Loading the browser CPU backend.' : 'Starting WebGPU.'
    } else if (data.type === 'progress') {
      if (data.info.status === 'progress' && data.info.file.endsWith('.onnx')) {
        loadTitle.textContent = 'Downloading depth model'
        const percent = Math.round(data.info.progress)
        if (Number.isFinite(percent)) progress.value = percent
        loadDetail.textContent = `${percent}% · 27.3 MB of model weights, cached for next time`
      }
    } else if (data.type === 'running') {
      loadTitle.textContent = 'Estimating depth'
      progress.removeAttribute('value')
      loadDetail.textContent = data.device === 'webgpu' ? 'Running on your GPU.' : 'Running locally with WebAssembly.'
    } else if (data.type === 'error') {
      workerBusy = false
      home(`Depth estimation failed. ${data.message}`)
    } else if (data.type === 'done') {
      workerBusy = false
      try {
        const { values, width, height } = data.result
        depthImage = makeDepthCanvas(values, width, height)
        showRawDepth()
        original = createLevel(depthToHeight(values, width, height), credit)
        showLevel(original, true)
      } catch (error) {
        home(error instanceof Error ? error.message : 'Could not build the terrain.')
      }
    }
  }
  const pixels = image.getContext('2d')!.getImageData(0, 0, image.width, image.height).data
  worker.postMessage({ id, pixels, width: image.width, height: image.height }, [pixels.buffer])
}

async function usePicture(blob: Promise<Blob> | Blob, name: string, credit: string) {
  const id = ++selection
  try {
    phase = 'scan'
    enterStudio(name)
    loader.hidden = false
    sweep.hidden = false
    progress.removeAttribute('value')
    loadTitle.textContent = 'Opening picture'
    loadDetail.textContent = 'The first run downloads the depth model.'
    const image = await photoCanvas(await blob, id)
    if (!image || id !== selection) return
    view!.setPhoto(image)
    startWorker(image, id, credit)
  } catch (error) {
    if (id === selection) home(error instanceof Error ? error.message : 'This picture could not be opened.')
  }
}

function openFile(picture?: File) {
  if (!picture || phase !== 'home') return
  void usePicture(picture, 'Your terrain', 'User-provided image')
}

function loadHash() {
  try {
    const level = decodeLevelHash(location.hash)
    if (!level) {
      if (phase !== 'home') home(undefined, false)
      return
    }
    if (phase !== 'home') home(undefined, false)
    phase = 'scan'
    enterStudio('Shared terrain')
    original = repairLevel(level)
    const map = terrainFromLevel(original.level)
    view!.setPhoto(makeDepthCanvas(map.heights, map.size, map.size, true))
    depthImage = makeDepthCanvas(map.heights, map.size, map.size)
    showLevel(original, false)
  } catch (error) {
    home(error instanceof Error ? error.message : 'The level link could not be opened.', false)
  }
}

choose.addEventListener('click', () => file.click())
file.addEventListener('change', () => { openFile(file.files?.[0]); file.value = '' })
const drop = element('drop')
for (const eventName of ['dragenter', 'dragover']) {
  drop.addEventListener(eventName, event => { event.preventDefault(); drop.classList.add('dragging') })
}
drop.addEventListener('dragleave', event => {
  if (!(event.relatedTarget instanceof Node) || !drop.contains(event.relatedTarget)) drop.classList.remove('dragging')
})
drop.addEventListener('drop', event => {
  event.preventDefault()
  drop.classList.remove('dragging')
  openFile(event.dataTransfer?.files[0])
})
document.querySelectorAll<HTMLButtonElement>('.sample').forEach(button => button.addEventListener('click', () => {
  if (phase !== 'home') return
  const key = button.dataset.sample as keyof typeof samples
  const sample = samples[key]
  const image = fetch(`${import.meta.env.BASE_URL}samples/${key}.png`).then(response => {
    if (!response.ok) throw new Error('The sample could not be loaded.')
    return response.blob()
  })
  void usePicture(image, sample.title, sample.credit)
}))

newPicture.addEventListener('click', () => home())
restart.addEventListener('click', () => { restartRun(); controls.show(true) })
element('again').addEventListener('click', () => { restartRun(); controls.show(true) })
easy.addEventListener('change', () => {
  if (!original) return
  if (!easy.checked) { showLevel(original, false, false); return }
  const tuned = repairLevel(original.level, EASY_CLIMB_LIMIT)
  showLevel(tuned.changedCells ? tuned : { ...tuned, changedCells: original.changedCells, maxChange: original.maxChange }, false, false)
})
showDepth.addEventListener('click', () => {
  viewingDepth = !viewingDepth
  view?.showDepth(viewingDepth)
  showDepth.textContent = viewingDepth ? 'Hide depth' : 'Show depth'
  showDepth.setAttribute('aria-pressed', String(viewingDepth))
})
showPath.addEventListener('click', () => {
  showRoute = !showRoute
  view?.showRoute(showRoute)
  showPath.textContent = showRoute ? 'Hide path' : 'Show path'
  showPath.setAttribute('aria-pressed', String(showRoute))
})
share.addEventListener('click', () => {
  if (!active) return
  const url = new URL(location.href)
  url.hash = encodeLevelHash(active)
  shareUrl.value = url.href
  element('copy-status').textContent = ''
  dialog.showModal()
  shareUrl.select()
  controls.reset()
})
element('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(shareUrl.value)
    element('copy-status').textContent = 'Link copied.'
  } catch {
    shareUrl.focus()
    shareUrl.select()
    element('copy-status').textContent = 'Select and copy the link.'
  }
})
download.addEventListener('click', () => {
  if (!active) return
  const url = URL.createObjectURL(new Blob([JSON.stringify(active) + '\n'], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'tiltcanvas-level.json'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
})

window.addEventListener('hashchange', loadHash)
loadHash()

// Read-only state for browser automation and agents: phase, marble, goal, and the verified route (grid cells).
;(window as unknown as { TiltCanvas: unknown }).TiltCanvas = {
  state: () => ({
    phase, elapsed, size: active?.size, start: active?.start, goal: active?.goal, path: route,
    ball: ball ? { x: ball.x, z: ball.z, vx: ball.vx, vz: ball.vz } : undefined,
  }),
}
