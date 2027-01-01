import * as THREE from 'three'
import { build } from './models'
import { clamp, lerp, rand } from './util'

export const ARENA = 20.5

export type Obstacle = { x: number; z: number; r: number; kind: 'pillar' | 'rock' | 'crystal'; hp: number; mesh: THREE.Object3D; on: boolean; shake: number }

/** 친구 기기에 같은 맵을 만들기 위한 장애물 정보 */
export type Spot = [Obstacle['kind'], number, number, number, number, number, number]

const SKY_TOP = new THREE.Color(0x2b2350), SKY_MID = new THREE.Color(0xb0567a), SKY_LOW = new THREE.Color(0xf0a070)

/** 금 간 판석 바닥: 보로노이로 색과 노멀을 같이 굽습니다. */
function paving(size = 1024, cells = 9) {
  const pts = Array.from({ length: cells * cells }, () => [rand(0.16, 0.84), rand(0.16, 0.84), Math.random()])
  const h = new Float32Array(size * size), col = new Uint8Array(size * size * 4), nrm = new Uint8Array(size * size * 4)
  const grain = Float32Array.from({ length: 256 * 256 }, () => Math.random())
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (x / size) * cells, v = (y / size) * cells, cx = Math.floor(u), cy = Math.floor(v)
      let a = 9, b = 9, id = 0
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const p = pts[((cy + j + cells) % cells) * cells + ((cx + i + cells) % cells)]
          // 체비쇼프 쪽으로 섞어 벽돌 같은 각진 판석을 만듭니다.
          const dx = Math.abs(cx + i + p[0] - u), dy = Math.abs(cy + j + p[1] - v), d = lerp(Math.hypot(dx, dy), Math.max(dx, dy), 0.55)
          if (d < a) { b = a; a = d; id = p[2] } else if (d < b) b = d
        }
      const e = clamp((b - a) / 0.11, 0, 1), g = grain[(y % 256) * 256 + (x % 256)], g2 = grain[((y >> 3) % 256) * 256 + ((x >> 3) % 256)]
      const i = y * size + x
      h[i] = Math.sqrt(e) * 0.75 + id * 0.25 * e + g * 0.05 + g2 * 0.05
      const k = lerp(0.4, 0.8 + id * 0.3 + (g - 0.5) * 0.12 + (g2 - 0.5) * 0.1, e)
      col.set([clamp(k * 168, 0, 255), clamp(k * 158, 0, 255), clamp(k * 160, 0, 255), 255], i * 4)
    }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const at = (i: number, j: number) => h[((y + j + size) % size) * size + ((x + i + size) % size)]
      const nx = (at(-1, 0) - at(1, 0)) * 2.6, ny = (at(0, -1) - at(0, 1)) * 2.6, l = Math.hypot(nx, ny, 1)
      nrm.set([(nx / l) * 127 + 128, (ny / l) * 127 + 128, (1 / l) * 127 + 128, 255], (y * size + x) * 4)
    }
  const tex = (d: Uint8Array<ArrayBuffer>, srgb: boolean) => {
    const t = new THREE.DataTexture(d, size, size)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.magFilter = THREE.LinearFilter
    t.minFilter = THREE.LinearMipmapLinearFilter
    t.generateMipmaps = true
    t.anisotropy = 8
    if (srgb) t.colorSpace = THREE.SRGBColorSpace
    t.needsUpdate = true
    return t
  }
  return { map: tex(col, true), normalMap: tex(nrm, false) }
}

function runeTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 1024
  const g = c.getContext('2d')!
  g.translate(512, 512)
  g.strokeStyle = '#fff'
  g.lineCap = 'round'
  const circle = (r: number, w: number) => { g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke() }
  circle(490, 9); circle(400, 5); circle(215, 7); circle(120, 4)
  for (let i = 0; i < 16; i++) {
    g.save()
    g.rotate((i / 16) * Math.PI * 2)
    g.translate(0, -445)
    g.lineWidth = 9
    g.beginPath()
    // 의미 없는 추상 문양
    for (let k = 0; k < 3; k++) { g.moveTo(rand(-20, 20), rand(-22, 22)); g.lineTo(rand(-20, 20), rand(-22, 22)) }
    g.moveTo(0, -24); g.lineTo(0, 24)
    g.stroke()
    g.restore()
  }
  g.lineWidth = 6
  for (let s = 0; s < 2; s++) {
    g.beginPath()
    for (let i = 0; i <= 4; i++) { const a = (i / 4) * Math.PI * 2 + (s * Math.PI) / 4; g.lineTo(Math.cos(a) * 398, Math.sin(a) * 398) }
    g.stroke()
  }
  const t = new THREE.CanvasTexture(c)
  t.anisotropy = 8
  return t
}

export class World {
  obstacles: Obstacle[] = []
  group = new THREE.Group()
  sun = new THREE.DirectionalLight(0xffc090, 2.9)
  private u = { uTime: { value: 0 }, uHero: { value: new THREE.Vector3() } }
  private rune: THREE.MeshBasicMaterial
  private runeK = 0
  private pillarGeo: THREE.BufferGeometry
  private crystalGeo: THREE.BufferGeometry
  private rockGeo: THREE.BufferGeometry
  private stone = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })
  private glow: THREE.MeshStandardMaterial
  private floaters: THREE.Object3D[] = []

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, noise: THREE.Texture) {
    scene.add(this.group)
    scene.fog = new THREE.Fog(0x8f4f70, 42, 110)

    const sky = new THREE.Mesh(new THREE.SphereGeometry(160, 24, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: { a: { value: SKY_TOP }, b: { value: SKY_MID }, c: { value: SKY_LOW } },
      vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 d; uniform vec3 a,b,c; void main(){ vec3 n=normalize(d); float h=n.y; vec3 k=mix(c,b,smoothstep(-.02,.2,h)); k=mix(k,a,smoothstep(.1,.6,h));
        float s=max(0.,dot(n,normalize(vec3(-.75,.32,-.5)))); k+=vec3(1.6,.8,.35)*pow(s,40.)+vec3(.5,.2,.1)*pow(s,6.); gl_FragColor=vec4(k,1.); }`,
    }))
    const env = new THREE.Scene()
    env.add(sky)
    const pm = new THREE.PMREMGenerator(renderer)
    scene.environment = pm.fromScene(env, 0.03, 1, 400).texture
    scene.environmentIntensity = 0.5
    pm.dispose()
    scene.add(sky)

    scene.add(new THREE.HemisphereLight(0x9aa6ff, 0x5a3a4a, 0.75))
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    Object.assign(this.sun.shadow.camera, { left: -19, right: 19, top: 19, bottom: -19, near: 1, far: 70 })
    this.sun.shadow.bias = -0.0006
    this.sun.shadow.normalBias = 0.035
    scene.add(this.sun, this.sun.target)

    // 섬 윗면
    const R = ARENA + 2.2, top = new THREE.RingGeometry(0, R, 96, 40).rotateX(-Math.PI / 2)
    const p = top.attributes.position, col = new Float32Array(p.count * 3), uv = top.attributes.uv
    const moss = new THREE.Color(0x2f6a5c), dirt = new THREE.Color(0x6d4f5e), base = new THREE.Color(0x9a96b4), c = new THREE.Color()
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z)
      const n = Math.sin(x * 0.42 + 1.3) * Math.cos(z * 0.37) + Math.sin(x * 0.91 + z * 0.6) * 0.5 + Math.sin(z * 1.3 - x * 0.5) * 0.3
      c.copy(base).lerp(dirt, clamp(n * 0.5 + 0.2, 0, 0.55)).lerp(moss, clamp((r - 11) / 9 + n * 0.45, 0, 0.9))
      const k = lerp(1, 0.72, clamp((r - 14) / 8, 0, 1))
      col.set([c.r * k, c.g * k, c.b * k], i * 3)
      uv.setXY(i, x / 15, z / 15)
      if (r > ARENA + 0.4) p.setY(i, -rand(0.1, 0.5) * (r - ARENA - 0.4))
    }
    top.setAttribute('color', new THREE.BufferAttribute(col, 3))
    top.computeVertexNormals()
    const ground = new THREE.Mesh(top, new THREE.MeshStandardMaterial({ ...paving(), vertexColors: true, roughness: 0.78, metalness: 0.02, normalScale: new THREE.Vector2(1.1, 1.1) }))
    ground.receiveShadow = true
    this.group.add(ground)

    // 섬 아랫면 바위
    const cliff = new THREE.CylinderGeometry(R, 3, 20, 40, 9, true).toNonIndexed(), q = cliff.attributes.position
    for (let i = 0; i < q.count; i++) {
      const y = q.getY(i), a = Math.atan2(q.getZ(i), q.getX(i)), t = (10 - y) / 20
      const k = 1 + (t > 0.01 ? 0.13 * Math.sin(a * 7 + y) + 0.08 * Math.sin(a * 17 - y * 2) : 0)
      q.setXYZ(i, q.getX(i) * k, y - 10.2, q.getZ(i) * k)
    }
    cliff.computeVertexNormals()
    this.group.add(new THREE.Mesh(cliff, new THREE.MeshStandardMaterial({ color: 0x5c4655, roughness: 1, flatShading: true })))

    // 구름 바다
    const sea = new THREE.Mesh(new THREE.CircleGeometry(150, 48).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { uTime: this.u.uTime, n: { value: noise } },
      vertexShader: 'varying vec2 w; varying float d; void main(){ vec4 m=modelMatrix*vec4(position,1.); w=m.xz; d=length(m.xz)/150.; gl_Position=projectionMatrix*viewMatrix*m; }',
      fragmentShader: `uniform sampler2D n; uniform float uTime; varying vec2 w; varying float d; void main(){
        float a=texture2D(n,w*.011+uTime*.0035).r, b=texture2D(n,w*.027-uTime*.005+a*.18).r; float k=a*.62+b*.48;
        vec3 c=mix(vec3(.10,.055,.15),vec3(.36,.15,.25),smoothstep(.3,.6,k)); c=mix(c,vec3(.95,.5,.36),smoothstep(.58,.95,k)*.85); c=mix(c,vec3(.69,.28,.24),smoothstep(.35,1.,d)); gl_FragColor=vec4(c,1.); }`,
    }))
    sea.position.y = -13
    this.group.add(sea)

    // 중앙 룬
    this.rune = new THREE.MeshBasicMaterial({ map: runeTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: 0, polygonOffset: true, polygonOffsetFactor: -1 })
    const rm = new THREE.Mesh(new THREE.CircleGeometry(5.4, 64).rotateX(-Math.PI / 2), this.rune)
    rm.position.y = 0.02
    this.group.add(rm)

    const shade = [0xa79a9c, 0x8f8388, 0xb8aaa4]
    this.pillarGeo = build([
      { g: new THREE.BoxGeometry(1.9, 0.4, 1.9), c: shade[1], p: [0, 0.2, 0], flat: true },
      { g: new THREE.CylinderGeometry(0.68, 0.78, 1.15, 10), c: shade[0], p: [0, 0.95, 0], flat: true },
      { g: new THREE.CylinderGeometry(0.66, 0.68, 1.0, 10), c: shade[2], p: [0.06, 2.0, 0.03], r: [0, 0.4, 0.02], flat: true },
      { g: new THREE.TorusGeometry(0.71, 0.08, 6, 20), c: 0xc99745, p: [0, 1.5, 0], r: [Math.PI / 2, 0, 0] },
      { g: new THREE.BoxGeometry(1.6, 0.32, 1.6), c: shade[0], p: [0.04, 2.62, 0], r: [0.05, 0.25, 0.07], flat: true },
      { g: new THREE.SphereGeometry(0.75, 9, 6), c: 0x4f8a62, p: [0.25, 2.72, 0.2], s: [1, 0.24, 1], flat: true },
    ])
    this.crystalGeo = build([[0, 0, 0, 1.5], [0.42, 0.1, 0.5, 1], [-0.4, 0.2, -0.45, 1.1], [0.1, 0.5, 0.3, 0.8], [-0.15, -0.48, 0.5, 0.75]].map(([x, z, t, s]) => (
      { g: new THREE.CylinderGeometry(0.02, 0.26 * s, 1.35 * s, 5), c: 0xff8a2a, e: 1, p: [x, 0.55 * s, z] as [number, number, number], r: [z * 0.9, t * 9, -x * 0.9] as [number, number, number], flat: true })))
    this.rockGeo = build([
      { g: new THREE.IcosahedronGeometry(1.25, 1), c: shade[1], p: [0, 0.5, 0], s: [1, 0.85, 1], flat: true },
      { g: new THREE.IcosahedronGeometry(0.6, 0), c: shade[0], p: [0.95, 0.2, 0.55], flat: true },
      { g: new THREE.SphereGeometry(1, 9, 6), c: 0x4f8a62, p: [-0.1, 1.35, 0], s: [0.9, 0.3, 0.9], flat: true },
    ])
    this.glow = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, emissive: 0xff5a10, emissiveIntensity: 1.1 })

    // 가장자리 난간 잔해
    for (let i = 0; i < 44; i++) {
      if (i % 11 > 7) continue
      const a = (i / 44) * Math.PI * 2, h = rand(0.5, 1.35)
      const m = new THREE.Mesh(build([{ g: new THREE.BoxGeometry(2.5, h, 0.8), c: shade[i % 3], flat: true }]), this.stone)
      m.position.set(Math.cos(a) * (ARENA + 0.95), h / 2 - 0.08, Math.sin(a) * (ARENA + 0.95))
      m.rotation.set(0, -a + Math.PI / 2 + rand(-0.06, 0.06), rand(-0.04, 0.04))
      m.castShadow = m.receiveShadow = true
      this.group.add(m)
    }
    // 떠다니는 바위
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(this.rockGeo, this.stone), a = rand(6.28), r = rand(28, 62)
      m.position.set(Math.cos(a) * r, rand(-9, 5), Math.sin(a) * r)
      m.scale.setScalar(rand(0.8, 3))
      m.rotation.y = rand(6)
      this.group.add(m)
      this.floaters.push(m)
    }

    // 풀: 바람에 흔들리고 주인공이 지나가면 눕습니다.
    const blade = (x: number, z: number, a: number, hgt: number) => {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute([x - Math.cos(a) * 0.055, 0, z - Math.sin(a) * 0.055, x + Math.cos(a) * 0.055, 0, z + Math.sin(a) * 0.055, x + Math.sin(a) * 0.14, hgt, z], 3))
      g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3))
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 2))
      return { g, c: 0x6fae7c }
    }
    const tuft = build(Array.from({ length: 9 }, () => blade(rand(-0.2, 0.2), rand(-0.2, 0.2), rand(6.28), rand(0.28, 0.62))))
    const gm = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 })
    gm.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u)
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec3 uHero;').replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 o=instanceMatrix[3].xyz; float k=position.y*position.y*2.2; transformed.x+=sin(uTime*1.9+o.x*.5+o.z*.3)*.13*k; transformed.z+=cos(uTime*1.5+o.z*.6)*.1*k;
        vec2 d=o.xz-uHero.xz; float l=length(d); float w=smoothstep(1.7,.3,l)*k; transformed.xz+=d/max(l,.1)*w*.9; transformed.y*=1.-.5*smoothstep(1.3,.2,l);`)
    }
    const grass = new THREE.InstancedMesh(tuft, gm, 620), mt = new THREE.Matrix4(), e = new THREE.Euler(), qt = new THREE.Quaternion()
    for (let i = 0; i < 620; i++) {
      const cl = i % 31, a = (Math.floor(i / 31) / 20) * 6.283 + cl * 0.02 + rand(-0.13, 0.13), r = lerp(10, ARENA - 0.3, Math.sqrt(Math.random())), s = rand(0.7, 1.5)
      mt.compose(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r), qt.setFromEuler(e.set(0, rand(6.28), 0)), new THREE.Vector3(s, s, s))
      grass.setMatrixAt(i, mt)
      grass.setColorAt(i, c.setHSL(rand(0.36, 0.47), 0.42, rand(0.5, 0.82)))
    }
    grass.receiveShadow = true
    grass.frustumCulled = false
    this.group.add(grass)
    this.reset()
  }

  private add(kind: Obstacle['kind'], x: number, z: number, r: number, hp: number, s = 1, turn = rand(6.28)) {
    const geo = { pillar: this.pillarGeo, rock: this.rockGeo, crystal: this.crystalGeo }[kind]
    const mesh = new THREE.Mesh(geo, kind === 'crystal' ? this.glow : this.stone)
    mesh.position.set(x, 0, z)
    mesh.rotation.y = turn
    mesh.scale.setScalar(s)
    mesh.castShadow = mesh.receiveShadow = true
    this.group.add(mesh)
    this.obstacles.push({ x, z, r, kind, hp, mesh, on: true, shake: 0 })
  }

  layout(): Spot[] { return this.obstacles.map((o) => [o.kind, o.x, o.z, o.r, Math.min(o.hp, 1e9), o.mesh.scale.x, o.mesh.rotation.y]) }

  reset(layout?: Spot[]) {
    for (const o of this.obstacles) this.group.remove(o.mesh)
    this.obstacles = []
    if (layout) { for (const a of layout) this.add(...a); return }
    const ring = (n: number, r: number, off: number, f: (x: number, z: number) => void) => {
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + off; f(Math.cos(a) * r, Math.sin(a) * r) }
    }
    ring(6, 8.6, 0.3, (x, z) => this.add('pillar', x, z, 0.95, 900))
    ring(5, 14.2, 0.9, (x, z) => this.add('rock', x, z, 1.35, Infinity, rand(0.95, 1.2)))
    ring(7, 12, 0.1, (x, z) => this.add('crystal', x + rand(-1, 1), z + rand(-1, 1), 0.6, 1))
  }

  /** 웨이브마다 폭발 수정이 다시 자랍니다. */
  regrow() {
    for (const o of this.obstacles) if (o.kind === 'crystal' && !o.on) { o.on = true; o.hp = 1; o.mesh.visible = true; o.mesh.scale.setScalar(0.01) }
  }

  pulse(k = 1) { this.runeK = Math.max(this.runeK, k) }

  collide(p: { x: number; z: number }, r: number): Obstacle | null {
    let hit: Obstacle | null = null
    for (const o of this.obstacles) {
      if (!o.on) continue
      const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), m = r + o.r
      if (d < m) { const k = m / (d || 1); p.x = o.x + dx * k; p.z = o.z + dz * k; hit = o }
    }
    const l = Math.hypot(p.x, p.z), lim = ARENA - r
    if (l > lim) { p.x *= lim / l; p.z *= lim / l }
    return hit
  }

  update(dt: number, hero: THREE.Vector3, focus: THREE.Vector3) {
    const t = (this.u.uTime.value += dt)
    this.u.uHero.value.copy(hero)
    this.runeK = Math.max(0, this.runeK - dt * 0.7)
    const k = 0.35 + 0.12 * Math.sin(t * 1.6) + this.runeK * 2.6
    this.rune.color.setRGB(k * 0.45, k * 1.25, k * 1.15)
    this.glow.emissiveIntensity = 1.2 + 0.5 * Math.sin(t * 3)
    this.floaters.forEach((f, i) => { f.position.y += Math.sin(t * 0.5 + i) * dt * 0.25; f.rotation.y += dt * 0.03 })
    for (const o of this.obstacles) {
      if (o.kind === 'crystal' && o.on && o.mesh.scale.x < 1) o.mesh.scale.setScalar(Math.min(1, o.mesh.scale.x + dt * 1.6))
      if (o.shake > 0) { o.shake = Math.max(0, o.shake - dt * 4); o.mesh.rotation.z = Math.sin(t * 60) * 0.05 * o.shake }
    }
    // 그림자 카메라를 텍셀 단위로 옮겨 그림자 떨림을 막습니다.
    const s = 38 / this.sun.shadow.mapSize.x * 4, x = Math.round(focus.x / s) * s, z = Math.round(focus.z / s) * s
    this.sun.target.position.set(x, 0, z)
    this.sun.position.set(x - 17, 25, z - 11)
  }
}
