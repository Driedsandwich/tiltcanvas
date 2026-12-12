import * as THREE from 'three'
import { BALL_RADIUS, sampleSurface } from '../core/index.js'
import type { Ball, Point, Terrain } from '../core/index.js'

type Mesh = THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>

export function makeDepthCanvas(values: Float32Array, width: number, height: number, contours = false) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const pixels = context.createImageData(width, height)
  let min = Infinity
  let max = -Infinity
  for (const value of values) {
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  const scale = max > min ? 1 / (max - min) : 0
  for (let i = 0; i < values.length; i++) {
    const t = (values[i] - min) * scale
    const band = contours && ((t * 13) % 1 < 0.1) ? 26 : 0
    const light = Math.round(28 + 216 * t ** 0.8)
    pixels.data[i * 4] = contours ? 42 + t * 125 - band : light
    pixels.data[i * 4 + 1] = contours ? 74 + t * 127 - band : light
    pixels.data[i * 4 + 2] = contours ? 70 + t * 83 - band : light
    pixels.data[i * 4 + 3] = 255
  }
  context.putImageData(pixels, 0, 0)
  return canvas
}

function canvasTexture(canvas: HTMLCanvasElement, anisotropy = 1) {
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = anisotropy
  return texture
}

function glowTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const context = canvas.getContext('2d')!
  const gradient = context.createRadialGradient(32, 32, 3, 32, 32, 31)
  gradient.addColorStop(0, '#d9ffcde8')
  gradient.addColorStop(0.27, '#a4f5a794')
  gradient.addColorStop(0.58, '#75ed9655')
  gradient.addColorStop(1, '#70fb9300')
  context.fillStyle = gradient
  context.fillRect(0, 0, 64, 64)
  return canvasTexture(canvas)
}

function release(object: THREE.Object3D) {
  object.traverse(child => {
    if ('geometry' in child) (child as Mesh).geometry.dispose()
    if ('material' in child) {
      const material = (child as Mesh).material
      for (const item of Array.isArray(material) ? material : [material]) item.dispose()
    }
  })
  object.removeFromParent()
}

export class BoardView {
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(38, 1, 0.025, 12)
  private renderer: THREE.WebGLRenderer
  private board = new THREE.Group()
  private surface?: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>
  private skirt?: Mesh
  private terrain?: Terrain
  private heightTop = 0
  private marble?: Mesh
  private glow?: THREE.Sprite
  private markers = new THREE.Group()
  private goalRing?: Mesh
  private route?: THREE.Line
  private photo?: THREE.Texture
  private depth?: THREE.Texture
  private bloom = glowTexture()
  private look = new THREE.Vector3()
  private target = new THREE.Vector3()
  private size = new THREE.Vector2()
  private observer: ResizeObserver
  private readonly nativeRatio = Math.min(window.devicePixelRatio, 1.5)
  private pixelRatio = this.nativeRatio
  private frameAverage = 1 / 60
  private resolutionCheckedAt = 0
  private shadowDirty = true
  private shadowRenderedAt = 0

  constructor(host: HTMLElement) {
    let canvas = document.createElement('canvas')
    const attributes: WebGLContextAttributes = { alpha: true, powerPreference: 'high-performance' }
    let context = canvas.getContext('webgl2', { ...attributes, antialias: true, failIfMajorPerformanceCaveat: true })
    const info = context?.getExtension('WEBGL_debug_renderer_info')
    const rendererName = info && context?.getParameter(info.UNMASKED_RENDERER_WEBGL)
    if (typeof rendererName === 'string' && /swiftshader|llvmpipe|softpipe|software rasterizer/i.test(rendererName)) {
      context?.getExtension('WEBGL_lose_context')?.loseContext()
      context = null
      canvas = document.createElement('canvas')
    }
    context ??= canvas.getContext('webgl2', { ...attributes, antialias: false })
    if (!context) throw new Error('TiltCanvas needs WebGL 2 to display the board.')
    this.renderer = new THREE.WebGLRenderer({ canvas, context, ...attributes })
    this.renderer.setPixelRatio(this.pixelRatio)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.setClearColor(0x16201c, 0)
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.25
    this.renderer.domElement.setAttribute('aria-hidden', 'true')
    host.replaceChildren(this.renderer.domElement)
    this.scene.add(this.board)
    this.scene.add(new THREE.HemisphereLight(0xe0f3ed, 0x566850, 2.15))
    const main = new THREE.DirectionalLight(0xfff1db, 2.0)
    main.position.set(-0.8, 1.65, 0.38)
    main.castShadow = true
    main.shadow.mapSize.set(512, 512)
    Object.assign(main.shadow.camera, { left: -0.9, right: 0.9, top: 0.9, bottom: -0.9, far: 4 })
    main.shadow.camera.updateProjectionMatrix()
    main.shadow.normalBias = 0.003
    main.shadow.bias = -0.0003
    this.scene.add(main)
    const fill = new THREE.DirectionalLight(0xa1e2c4, 0.85)
    fill.position.set(0.7, 0.6, -0.9)
    this.scene.add(fill)
    this.observer = new ResizeObserver(() => this.resize(host))
    this.observer.observe(host)
    this.resize(host)
  }

  private resize(host: HTMLElement) {
    if (!host.clientWidth || !host.clientHeight) return
    this.size.set(host.clientWidth, host.clientHeight)
    this.camera.aspect = this.size.x / this.size.y
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(this.size.x, this.size.y, false)
  }

  setPhoto(image: HTMLCanvasElement) {
    this.photo?.dispose()
    this.depth?.dispose()
    this.depth = undefined
    this.photo = canvasTexture(image, Math.min(8, this.renderer.capabilities.getMaxAnisotropy()))
    this.terrain = undefined
    this.heightTop = 0
    this.resetSurface(2)
    this.setRise(0)
    this.board.rotation.set(0, 0, 0)
    this.look.set(0, 0, 0)
  }

  private resetSurface(size: number) {
    for (const child of [...this.board.children]) release(child)
    this.skirt = undefined
    this.marble = undefined
    this.glow = undefined
    this.route = undefined
    this.goalRing = undefined
    this.markers = new THREE.Group()

    const geometry = new THREE.PlaneGeometry(1, 1, size - 1, size - 1).rotateX(-Math.PI / 2)
    const material = new THREE.MeshStandardMaterial({
      map: this.photo ?? null, roughness: 0.91,
    })
    this.surface = new THREE.Mesh(geometry, material)
    this.surface.receiveShadow = true
    this.surface.castShadow = true
    this.board.add(this.surface)
  }

  setLevel(terrain: Terrain, start: Point, goal: Point, path: Point[], depth: HTMLCanvasElement) {
    this.terrain = terrain
    this.heightTop = terrain.heights.reduce((max, value) => Math.max(max, value), 0)
    this.resetSurface(terrain.size)
    this.depth?.dispose()
    this.depth = canvasTexture(depth)
    const segments = (terrain.size - 1) * 4
    const skirt = new THREE.BufferGeometry()
    skirt.setAttribute('position', new THREE.BufferAttribute(new Float32Array(segments * 6 * 3), 3))
    this.skirt = new THREE.Mesh(skirt, new THREE.MeshStandardMaterial({
      color: 0x435950, roughness: 1, side: THREE.DoubleSide,
    }))
    this.skirt.frustumCulled = false
    this.board.add(this.skirt)
    this.setRise(1)

    this.marble = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 24, 16), new THREE.MeshStandardMaterial({
      color: 0xebffdc, emissive: 0x83ff8a, emissiveIntensity: 1.09, roughness: 0.21, metalness: 0.18,
    }))
    this.marble.castShadow = true
    this.board.add(this.marble)
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.bloom, blending: THREE.AdditiveBlending, opacity: 0.85, depthWrite: false,
    }))
    this.glow.scale.setScalar(0.102)
    this.board.add(this.glow)
    this.board.add(this.markers)
    this.placeMarker(start, false)
    this.placeMarker(goal, true)

    const coordinates = path.flatMap(({ x, z }) => {
      const u = x / (terrain.size - 1)
      const v = z / (terrain.size - 1)
      return [u - 0.5, sampleSurface(terrain, u, v).y + 0.003, v - 0.5]
    })
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(coordinates, 3))
    this.route = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xe7ffe3, transparent: true, opacity: 0.58 }))
    this.route.visible = false
    this.board.add(this.route)
  }

  private placeMarker(point: Point, goal: boolean) {
    if (!this.terrain) return
    const x = point.x / (this.terrain.size - 1)
    const z = point.z / (this.terrain.size - 1)
    const { y, dx, dz } = sampleSurface(this.terrain, x, z)
    const holder = new THREE.Group()
    const normal = new THREE.Vector3(-dx, 1, -dz).normalize()
    holder.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal)
    holder.position.set(x - 0.5, y + 0.008, z - 0.5)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(goal ? 0.032 : 0.023, goal ? 0.0027 : 0.0018, 7, 42),
      new THREE.MeshBasicMaterial({ color: goal ? 0xffd584 : 0xb6f6cb }))
    ring.rotation.x = -Math.PI / 2
    const pad = new THREE.Mesh(new THREE.CircleGeometry(goal ? 0.032 : 0.023, 42), new THREE.MeshBasicMaterial({
      color: goal ? 0xffc661 : 0x8ceca7, transparent: true, opacity: 0.27,
      side: THREE.DoubleSide, depthWrite: false,
    }))
    pad.rotation.x = -Math.PI / 2
    holder.add(pad, ring)
    this.markers.add(holder)
    if (goal) this.goalRing = ring
  }

  setRise(amount: number) {
    if (!this.surface) return
    this.shadowDirty = true
    const vertices = this.surface.geometry.attributes.position
    for (let i = 0; i < vertices.count; i++) vertices.setY(i, (this.terrain?.heights[i] ?? 0) * amount)
    vertices.needsUpdate = true
    this.surface.geometry.computeVertexNormals()
    this.surface.geometry.computeBoundingSphere()
    if (this.skirt && this.terrain) this.updateSkirt(vertices as THREE.BufferAttribute, this.terrain.size)
  }

  private updateSkirt(surface: THREE.BufferAttribute, size: number) {
    const positions = this.skirt!.geometry.attributes.position
    const side = size - 1
    let offset = 0
    const connect = (a: number, b: number) => {
      const ax = surface.getX(a)
      const bx = surface.getX(b)
      const az = surface.getZ(a)
      const bz = surface.getZ(b)
      const ay = surface.getY(a)
      const by = surface.getY(b)
      positions.setXYZ(offset++, ax, ay, az)
      positions.setXYZ(offset++, bx, by, bz)
      positions.setXYZ(offset++, ax, -0.025, az)
      positions.setXYZ(offset++, bx, by, bz)
      positions.setXYZ(offset++, bx, -0.025, bz)
      positions.setXYZ(offset++, ax, -0.025, az)
    }
    for (let i = 0; i < side; i++) {
      connect(i + 1, i)
      connect(i + side * size, i + 1 + side * size)
      connect(i * size, (i + 1) * size)
      connect((i + 1) * size + side, i * size + side)
    }
    positions.needsUpdate = true
    this.skirt!.geometry.computeVertexNormals()
  }

  showDepth(show: boolean) {
    if (!this.surface) return
    this.surface.material.map = (show ? this.depth : this.photo) ?? null
  }

  showRoute(show: boolean) {
    if (this.route) this.route.visible = show
  }

  render(ball: Ball | undefined, tilt: Point, dt: number, time: number, animate: boolean) {
    this.frameAverage += (dt - this.frameAverage) * 0.12
    if (time - this.resolutionCheckedAt > 0.8) {
      const previous = this.pixelRatio
      if (this.frameAverage > 0.023) this.pixelRatio = Math.max(0.55, this.pixelRatio * 0.79)
      if (this.frameAverage < 0.0178) this.pixelRatio = Math.min(this.nativeRatio, this.pixelRatio * 1.08)
      if (this.pixelRatio !== previous) this.renderer.setPixelRatio(this.pixelRatio)
      this.resolutionCheckedAt = time
    }
    const blend = animate ? 1 - Math.exp(-dt * 9) : 1
    const rotateX = (tilt.z * 0.14 - this.board.rotation.x) * blend
    const rotateZ = (-tilt.x * 0.14 - this.board.rotation.z) * blend
    this.board.rotation.x += rotateX
    this.board.rotation.z += rotateZ
    this.shadowDirty ||= Math.abs(rotateX) + Math.abs(rotateZ) > 0.00025
    this.markers.visible = !!ball
    if (this.marble && this.glow) {
      const visible = !!ball && !ball.fallen
      this.shadowDirty ||= this.marble.visible !== visible
      this.marble.visible = this.glow.visible = visible
      if (ball) {
        this.shadowDirty ||= Math.hypot(this.marble.position.x - ball.x + 0.5, this.marble.position.z - ball.z + 0.5) > 0.0003
        this.marble.position.set(ball.x - 0.5, ball.y, ball.z - 0.5)
        this.glow.position.copy(this.marble.position)
      }
    }
    if (this.goalRing) this.goalRing.scale.setScalar(animate ? 1 + 0.09 * Math.sin(2.4 * time) : 1)
    const follow = ball && animate ? 0.20 : 0
    this.target.set(((ball?.x ?? 0.5) - 0.5) * follow, this.heightTop * 0.29, ((ball?.z ?? 0.5) - 0.5) * follow)
    this.look.lerp(this.target, blend)
    const fit = Math.max(1.13, 1.42 / this.camera.aspect) * (1 + Math.max(0, this.heightTop - 0.3) * 0.55)
    this.camera.position.set(this.look.x + 0.11 * fit, this.look.y + 1.02 * fit, this.look.z + 1.06 * fit)
    this.camera.lookAt(this.look)
    if (this.shadowDirty && time - this.shadowRenderedAt >= 1 / 30) {
      this.renderer.shadowMap.needsUpdate = true
      this.shadowRenderedAt = time
      this.shadowDirty = false
    }
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.observer.disconnect()
    release(this.board)
    this.photo?.dispose()
    this.depth?.dispose()
    this.bloom.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }
}
