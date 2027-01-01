import { afterEach, expect, it, vi } from 'vitest'
import { createLevel, encodeLevelHash } from '../src/core/index.js'

vi.mock('../src/web/view.js', () => ({
  makeDepthCanvas: () => ({}),
  BoardView: class {
    setPhoto() {}
    setLevel() {}
    showDepth() {}
    showRoute() {}
    render() {}
    dispose() {}
  },
}))

class Control extends EventTarget {
  constructor(readonly id: string) { super() }
  firstElementChild = { style: {} }
  checked = false
  textContent = ''
  attributes = new Map<string, string>()
  setAttribute(name: string, value: string) { this.attributes.set(name, value) }
  matches(selector: string) {
    return (this.id === 'easy' || this.id === 'share-url') && selector.split(/,\s*/).includes('input')
  }
  focus() {}
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

// Exercise the page handlers on a shared level without a renderer or model.
async function openBoard(level = createLevel(new Float32Array(16), 'Original test grid').level) {
  const elements = new Map<string, Control>()
  function element(id: string) {
    if (!elements.has(id)) elements.set(id, new Control(id))
    return elements.get(id)!
  }
  let frame!: FrameRequestCallback
  let time = 0
  const page = Object.assign(new EventTarget(), { clearTimeout })
  vi.stubGlobal('screen', { orientation: { angle: 0 } })
  vi.stubGlobal('window', page)
  vi.stubGlobal('HTMLElement', Control)
  vi.stubGlobal('document', { getElementById: element, querySelectorAll: () => [] })
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  vi.stubGlobal('location', { hash: encodeLevelHash(level) })
  vi.stubGlobal('history', { replaceState: vi.fn() })
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frame = callback })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  await import('../src/web/main.js')
  const { state } = (page as unknown as { TiltCanvas: { state(): { elapsed: number; path: unknown[] } } }).TiltCanvas
  function tick() {
    time += 100
    frame(time)
  }
  function tilt(key: string, target: Control) {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key })
    Object.defineProperty(event, 'target', { value: target })
    page.dispatchEvent(event)
    tick()
    page.dispatchEvent(Object.assign(new Event('keyup'), { key }))
  }
  tick()
  return { element, state, tilt }
}

it('accepts tilt keys while the Easy mode checkbox still has focus', async () => {
  const { element, state, tilt } = await openBoard()
  tilt('d', element('share-url'))
  expect(state().elapsed).toBe(0)
  const easy = element('easy')
  for (const key of ['ArrowRight', 'd']) {
    easy.checked = !easy.checked
    easy.dispatchEvent(new Event('change'))
    tilt(key, easy)
    expect(state().elapsed).toBeGreaterThan(0)
  }
})

it('clears the previous route and time when choosing a new picture', async () => {
  const { element, state, tilt } = await openBoard()
  tilt('w', element('viewport'))
  expect(state().elapsed).toBeGreaterThan(0)
  expect(state().path.length).toBeGreaterThan(0)
  element('new-picture').dispatchEvent(new Event('click'))
  expect(state()).toMatchObject({ phase: 'home', elapsed: 0, path: [] })
})

it('finishes when the marble rolls through the goal between frames', async () => {
  const level = createLevel(new Float32Array(100), 'Original test grid').level
  level.start = { x: 1, z: 4 }
  level.goal = { x: 5, z: 4 }
  const { element, state, tilt } = await openBoard(level)
  const board = element('viewport')
  for (let i = 0; i < 8; i++) tilt('d', board)
  expect(state()).toMatchObject({ phase: 'play' })
  // This 100 ms frame crosses the center and ends beyond the far edge.
  tilt('d', board)
  expect(state()).toMatchObject({ phase: 'won' })
})
