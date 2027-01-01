import type { Point } from '../core/index.js'

const keymap: Record<string, Point> = {
  arrowleft: { x: -1, z: 0 }, a: { x: -1, z: 0 },
  arrowright: { x: 1, z: 0 }, d: { x: 1, z: 0 },
  arrowup: { x: 0, z: -1 }, w: { x: 0, z: -1 },
  arrowdown: { x: 0, z: 1 }, s: { x: 0, z: 1 },
}

export function createControls(board: HTMLElement, joystick: HTMLElement, motion: HTMLButtonElement, active: () => boolean) {
  const keys = new Set<string>()
  const stick = joystick.firstElementChild as HTMLElement
  let drag: Point | undefined
  let dragOrigin: Point | undefined
  let dragPointer: number | undefined
  let motionTilt: Point | undefined
  let calibration: Point | undefined
  let sensorOn = false
  const coarse = matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0
  motion.hidden = !coarse || !('DeviceOrientationEvent' in window)
  const clampAxis = (value: number) => Math.max(-1, Math.min(1, value))

  window.addEventListener('keydown', event => {
    const key = event.key.toLowerCase()
    if (!Object.hasOwn(keymap, key) || !active() || event.altKey || event.metaKey || event.ctrlKey ||
        (event.target instanceof HTMLElement && event.target.id !== 'easy' &&
          event.target.matches('input, textarea, select, [contenteditable]'))) return
    event.preventDefault()
    keys.add(key)
  })
  window.addEventListener('keyup', event => keys.delete(event.key.toLowerCase()))
  window.addEventListener('blur', () => { keys.clear(); clearDrag() })

  function attachDrag(element: HTMLElement, isStick: boolean) {
    element.addEventListener('pointerdown', event => {
      if (!active() || event.button !== 0 || (event.pointerType === 'touch' && !isStick) || dragPointer !== undefined) return
      const rect = element.getBoundingClientRect()
      dragOrigin = isStick ? { x: rect.left + rect.width / 2, z: rect.top + rect.height / 2 } : { x: event.clientX, z: event.clientY }
      dragPointer = event.pointerId
      drag = { x: 0, z: 0 }
      element.setPointerCapture(event.pointerId)
      if (!isStick) board.focus({ preventScroll: true })
      update(event)
    })
    function update(event: PointerEvent) {
      if (!dragOrigin || event.pointerId !== dragPointer) return
      const range = isStick ? 28 : 68
      drag = { x: clampAxis((event.clientX - dragOrigin.x) / range), z: clampAxis((event.clientY - dragOrigin.z) / range) }
      if (isStick) stick.style.transform = `translate(${drag.x * 23}px, ${drag.z * 23}px)`
    }
    element.addEventListener('pointermove', update)
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      element.addEventListener(name, event => {
        if ((event as PointerEvent).pointerId === dragPointer) clearDrag()
      })
    }
  }

  function clearDrag() {
    dragOrigin = drag = undefined
    dragPointer = undefined
    stick.style.transform = ''
  }

  attachDrag(board, false)
  attachDrag(joystick, true)

  window.addEventListener('deviceorientation', event => {
    if (!sensorOn || event.beta === null || event.gamma === null) return
    const raw = { x: event.gamma, z: event.beta }
    calibration ??= raw
    const gamma = raw.x - calibration.x
    const beta = raw.z - calibration.z
    const angle = (screen.orientation?.angle ?? 0) * Math.PI / 180
    const calibrate = (value: number) => Math.abs(value) < 2 ? 0 : clampAxis(value / 24)
    motionTilt = {
      x: calibrate(gamma * Math.cos(angle) - beta * Math.sin(angle)),
      z: calibrate(beta * Math.cos(angle) + gamma * Math.sin(angle)),
    }
  })
  motion.addEventListener('click', async () => {
    try {
      if (!sensorOn) {
        const eventType = DeviceOrientationEvent as typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> }
        if (eventType.requestPermission && await eventType.requestPermission() !== 'granted') {
          motion.textContent = 'Motion permission declined'
          return
        }
      }
      sensorOn = !sensorOn
      calibration = motionTilt = undefined
      motion.setAttribute('aria-pressed', String(sensorOn))
      motion.textContent = sensorOn ? 'Disable motion controls' : 'Enable motion controls'
    } catch {
      motion.textContent = 'Motion controls unavailable'
    }
  })
  return {
    show(visible: boolean) { joystick.hidden = !coarse || !visible },
    reset() { keys.clear(); clearDrag(); calibration = motionTilt = undefined },
    read(): Point {
      if (keys.size) {
        const point = { x: 0, z: 0 }
        for (const key of keys) {
          point.x += keymap[key].x
          point.z += keymap[key].z
        }
        return { x: clampAxis(point.x), z: clampAxis(point.z) }
      }
      return drag ?? motionTilt ?? { x: 0, z: 0 }
    },
  }
}
