import * as THREE from 'three'
import type { Sfx, Sound } from './audio'
import { baseMods, BITS, FOES, HEROES, LAST_WAVE, LEVELS, PLUS_DMG, plusCost, STARS, UPGRADES, wakeOf, waveFoes, WEAPONS, type Foe, type Hero, type Mods, type Upgrade, type Weapon } from './data'
import { ELEM, FIRE, FX, G, GLOW, SMOKE, PETALS, SPARK, type Elem, type GroundHandle } from './fx'
import type { Input } from './input'
import type { Link } from './net'
import { beamGeo, makeRig, pinwheelGeo, shardsOf, type Rig } from './models'
import type { Post } from './post'
import { angDiff, clamp, damp, lerp, rand, type RGB } from './util'
import { ARENA, type Obstacle, type Spot, type World } from './world'

type V = { x: number; z: number }

/** 한 영웅이 이번 프레임에 하려는 일. 이 기기, 2P 키보드, 친구 기기가 모두 이 모양으로 들어옵니다. */
export type Intent = { mx: number; my: number; want: number | null; fire: boolean }

class Player {
  rig: Rig
  hero: Hero
  p = new THREE.Vector3(0, 0, 3)
  v: V = { x: 0, z: 0 }
  face = 0
  hp: number
  max: number
  cd = 0
  combo = 0
  ult = 0
  ultOn = false
  dodgeCd = 0
  roll = 0
  rollDir: V = { x: 0, z: 1 }
  safe = 0
  leap: { t: number; from: V; to: V } | null = null
  storm = 0
  stormN = 0
  recoil = 0
  swing = 0
  squash = 0
  walk = 0
  mods: Mods = baseMods()
  taken = new Map<string, number>()
  ctl: Intent = { mx: 0, my: 0, want: null, fire: false }
  orbs: THREE.Mesh[] = []
  orbCd = new Map<number, number>()
  ring: GroundHandle | null = null
  /** 주운 무기. 영웅 곁에 떠서 함께 싸웁니다. */
  arm: { w: Weapon; lv: number; rig: Rig } | null = null
  armCd = 0
  /** 강화 단계와 모은 조각 */
  plus = 0
  bits = 0
  wakeCd = 0
  /** 쓰러졌을 때 친구가 일으킨 정도 0~1 */
  rev = 0
  /** 손님 기기: 방장이 알려 준 위치 */
  net = { x: 0, y: 0, z: 0, vx: 0, vz: 0, leap: -1 }
  constructor(h: Hero) { this.hero = h; this.rig = makeRig(h.id); this.hp = this.max = h.hp }
}

type Act = { k: string; t: number; len: number; x: number; z: number; dx: number; dz: number; g?: GroundHandle; done?: boolean }

type Enemy = {
  id: number; kind: Foe; rig: Rig; p: THREE.Vector3; v: V; hp: number; max: number; r: number; face: number; scale: number
  rise: number; stun: number; act: Act | null; cd: number; walk: number
  burn: number; burnDps: number; burnTick: number; chill: number; frozen: number; shock: number
  flash: number; squash: number; lean: V; dead: boolean; dmg: number; pat: number; rage: boolean; barT: number; lastHit: number; idle: number
  /** 손님 기기: 방장이 알려 준 위치 */
  tx: number; tz: number
}

type Shot = { x: number; y: number; z: number; vx: number; vz: number; r: number; life: number; dmg: number; elem: Elem; foe: boolean; pierce: number; hit: Set<number>; heavy: boolean; mesh: THREE.Mesh; puff: number; id: number; owner: Player | null; burst: number; back: boolean; turned: boolean; full: number }
type ShotOpt = { r: number; life: number; dmg: number; elem: Elem; foe?: boolean; pierce?: number; heavy?: boolean; size?: number; y?: number; burst?: number; back?: number }
type Mote = { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; heal: boolean }
type Drop = { id: number; w: Weapon; lv: number; x: number; z: number; t: number; rig: Rig; beam: THREE.Mesh; hold: number }
type Num = { x: number; y: number; z: number; vx: number; t: number; life: number; text: string; css: string; size: number }
type Later = { t: number; f: () => void }

export type Hud = {
  hp(v: number, max: number): void
  ult(k: number, ready: boolean): void
  dodge(k: number): void
  wave(n: number, left: number, endless: boolean): void
  combo(n: number): void
  arm(a: { name: string; text: string; lv: number; plus: number; k: number } | null): void
  banner(title: string, sub: string): void
  boss(k: number | null): void
  choose(list: Upgrade[], taken: Map<string, number>, title: string, done: (u: Upgrade) => void): void
  /** 친구가 고르기를 기다리는 중 */
  wait(on: boolean): void
  mate(m: { name: string; hp: number; ult: number } | null): void
  over(win: boolean, s: { wave: number; score: number; kills: number; time: number; combo: number }): void
}

/** 친구 기기에도 그대로 재생할 이펙트 */
const TAPED = new Set(['sparks', 'fire', 'smoke', 'flash', 'ground', 'light', 'ripple', 'debris', 'spike', 'bolt', 'impact', 'explode'])
const KINDS = Object.keys(FOES) as Foe[]
const ACTS = ['', 'bite', 'spit', 'aim', 'dash', 'fuse', 'slam', 'bslam', 'rain', 'fan', 'baim', 'bdash']
const STATES = ['menu', 'play', 'pick', 'over'] as const

export type Mode = 'solo' | 'duo' | 'host' | 'guest'

export class Game {
  state: 'menu' | 'play' | 'pick' | 'over' = 'menu'
  paused = false
  mode: Mode = 'solo'
  players: Player[] = []
  /** 이 기기의 주인공 (카메라와 화면 표시) */
  local: Player
  /** 지금 처리 중인 영웅. 영웅 기술 코드는 모두 이 값을 봅니다. */
  me: Player
  /** 한 기기에서 둘이 할 때 2P 조작 */
  second: (() => { mx: number; my: number; fire: boolean; aim: { x: number; y: number } | null; dodge: boolean; ult: boolean }) | null = null
  foes: Enemy[] = []
  wave = 0
  score = 0
  kills = 0
  time = 0
  bestCombo = 0
  level = 1
  endless = false

  private scene: THREE.Scene
  private cam: THREE.PerspectiveCamera
  private fx: FX
  private raw: FX
  private link: Link | null = null
  private out: unknown[] = []
  /** 켜져 있으면 친구에게 보내지 않습니다 (양쪽이 각자 그리는 것) */
  private mute = false
  /** 낱개 입자까지 보낼 때 */
  private fine = false
  private castT = 0
  private seq = 0
  private seen = -1
  private press = { d: 0, u: 0 }
  private got = { d: 0, u: 0 }
  private held = new Map<number, GroundHandle>()
  private remotePick: ((id: string) => void) | null = null
  private remoteIn: Intent = { mx: 0, my: 0, want: null, fire: false }
  private bossK: number | null = null
  private leftN = 0
  private world: World
  private post: Post
  private snd: Sound
  private input: Input
  private hud: Hud
  private g2: CanvasRenderingContext2D
  private shots: Shot[] = []
  private motes: Mote[] = []
  private nums: Num[] = []
  private drops: Drop[] = []
  /** 무기가 안 나온 채 쓰러뜨린 수. 많을수록 잘 나옵니다. */
  private dry = 0
  private beam = beamGeo()
  private beamMat = STARS.map((s) => new THREE.MeshBasicMaterial({ color: new THREE.Color(...s.glow), vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide }))
  private later: Later[] = []
  private queue: Foe[] = []
  private spawnT = 0
  private nextId = 1
  private clearT = -1
  private combo = 0
  private comboT = 0
  private stop = 0
  private slowmo = 0
  private trauma = 0
  private kick = new THREE.Vector3()
  private zoom = 0
  private spread = 1
  private focus = new THREE.Vector3()
  private menuT = 0
  private orbA = 0
  private moteMesh: THREE.InstancedMesh
  private icicle = new THREE.OctahedronGeometry(1, 0).scale(0.15, 0.15, 1)
  private blob = new THREE.SphereGeometry(1, 12, 9)
  private wheel = pinwheelGeo()
  private shotMat: Record<Elem, THREE.MeshBasicMaterial>

  constructor(o: { scene: THREE.Scene; cam: THREE.PerspectiveCamera; fx: FX; world: World; post: Post; snd: Sound; input: Input; hud: Hud; overlay: HTMLCanvasElement }) {
    this.scene = o.scene; this.cam = o.cam; this.fx = this.raw = o.fx; this.world = o.world; this.post = o.post; this.snd = o.snd; this.input = o.input; this.hud = o.hud
    this.g2 = o.overlay.getContext('2d')!
    const mk = (e: Elem) => new THREE.MeshBasicMaterial({ color: new THREE.Color(...ELEM[e].hot) })
    this.shotMat = { fire: mk('fire'), ice: mk('ice'), bolt: mk('bolt'), rock: mk('rock'), void: mk('void'), leaf: mk('leaf'), wind: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 2.1, 1.6), side: THREE.DoubleSide }), drum: mk('drum') }
    this.moteMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.17, 0), new THREE.MeshBasicMaterial(), 160)
    this.moteMesh.frustumCulled = false
    this.moteMesh.setColorAt(0, new THREE.Color())
    this.moteMesh.count = 0
    this.scene.add(this.moteMesh)
    this.me = this.local = new Player(HEROES[0])
    this.players = [this.me]
    this.scene.add(this.me.rig.root)
    this.input.onDodge = () => { this.press.d++; this.as(this.local, () => this.dodge()) }
    this.input.onUlt = () => { this.press.u++; if (this.mode !== 'guest') this.as(this.local, () => this.ult()) }
  }

  get mods() { return this.me.mods }
  get taken() { return this.me.taken }

  private as(p: Player, f: () => void) {
    const o = this.me
    this.me = p
    try { f() } finally { this.me = o }
  }
  private quiet(f: () => void) {
    const o = this.mute
    this.mute = true
    try { f() } finally { this.mute = o }
  }
  private alive() { return this.players.filter((p) => p.hp > 0) }
  /** 가장 가까운, 서 있는 영웅 */
  private near(x: number, z: number): Player {
    let best = this.local, bd = Infinity
    for (const p of this.players) { const d = Math.hypot(p.p.x - x, p.p.z - z); if (p.hp > 0 && d < bd) { bd = d; best = p } }
    return best
  }

  // ── 친구에게 보내는 것들 ───────────────────────

  private emit(...m: unknown[]) { if (this.mode === 'host' && !this.mute) this.out.push(m) }
  private sfx(k: Sfx) { this.snd.play(k); this.emit('a', k) }
  private mood(n: number) { this.snd.mood = n; this.emit('mood', n) }
  private punch(k: number) { this.post.punch = Math.max(this.post.punch, k); this.emit('punch', k) }
  private banner(a: string, b: string) { this.hud.banner(a, b); this.emit('ban', a, b) }
  private hp() { if (this.me === this.local) this.hud.hp(this.me.hp, this.me.max) }
  private boss(k: number | null) { this.bossK = k; this.hud.boss(k) }

  /** 이펙트 호출을 그대로 실행하면서 친구에게 보낼 목록에도 적습니다. */
  private taped(): FX {
    let id = 0
    return new Proxy(this.raw, {
      get: (t, k) => {
        const v: unknown = Reflect.get(t, k)
        if (typeof v !== 'function') return v
        return (...a: unknown[]) => {
          const res: unknown = Reflect.apply(v, t, a)
          if (!TAPED.has(String(k)) && !(k === 'p' && this.fine)) return res
          if (k !== 'ground' || !(a[6] as { hold?: boolean } | undefined)?.hold) { this.emit('f', k, a); return res }
          const n = ++id, h = res as GroundHandle
          this.emit('f', k, a, n)
          return { set: (x: number, z: number) => { h.set(x, z); this.emit('gs', n, x, z) }, end: () => { h.end(); this.emit('ge', n) } } satisfies GroundHandle
        }
      },
    })
  }

  connect(l: Link | null) { this.link = l }

  /** 첫 전투에서 끊기지 않도록 모델을 미리 만들어 둡니다. */
  warm() {
    const all = (Object.keys(FOES) as Foe[]).map((k) => makeRig(k).root)
    all.forEach((r) => this.scene.add(r))
    this.post.composer.renderer.compile(this.scene, this.cam)
    all.forEach((r) => this.scene.remove(r))
  }

  private party(hs: Hero[], mine = 0) {
    for (const p of this.players) this.leave(p)
    this.players = hs.map((h) => new Player(h))
    for (const p of this.players) this.scene.add(p.rig.root)
    this.me = this.local = this.players[mine]
  }
  private leave(p: Player) {
    this.scene.remove(p.rig.root)
    for (const o of p.orbs) this.scene.remove(o)
    p.ring?.end()
    p.orbs = []
    this.disarm(p)
  }

  setHero(h: Hero) {
    this.party([h])
    this.me.p.set(0, 0, 0)
    this.me.squash = 1
    this.menuT = 0
    const c = ELEM[h.elem]
    this.fx.ground(G.ring, 0, 0, 3.4, 0.6, c.hot)
    this.fx.sparks(0, 0.5, 0, 0, 0, 22, c.hot, 7, 1)
    this.fx.light(0, 2, 0, c.hot, 28, 0.6)
    this.world.pulse(0.7)
  }

  private wipe() {
    for (const e of this.foes) this.dispose(e)
    for (const d of this.drops) this.unDrop(d)
    this.drops = []
    this.dry = 5
    for (const s of this.shots) this.scene.remove(s.mesh)
    for (const p of this.players) { for (const o of p.orbs) this.scene.remove(o); p.orbs = []; p.ring = null }
    this.foes = []; this.shots = []; this.motes = []; this.nums = []; this.later = []; this.queue = []; this.out = []
    this.held.clear()
    this.fx.clear()
    this.bossK = null
  }

  start(h: Hero | Hero[], level: number, mode: Mode = 'solo', layout?: Spot[]) {
    const hs = Array.isArray(h) ? h : [h]
    this.wipe()
    this.mode = mode
    this.fx = mode === 'host' ? this.taped() : this.raw
    this.world.reset(layout)
    this.party(hs, mode === 'guest' ? 1 : 0)
    this.players.forEach((p, i) => {
      const c = ELEM[p.hero.elem].mid
      p.p.set(hs.length > 1 ? i * 3 - 1.5 : 0, 0, 2)
      p.net.x = p.p.x
      p.net.z = p.p.z
      p.ring = this.raw.ground(G.foot, p.p.x, p.p.z, 1.05, 1, [c[0] * 0.5, c[1] * 0.5, c[2] * 0.5], { hold: true })
    })
    this.level = level
    this.wave = this.score = this.kills = this.time = this.combo = this.bestCombo = this.leftN = 0
    this.press = { d: 0, u: 0 }
    this.got = { d: 0, u: 0 }
    this.remoteIn = { mx: 0, my: 0, want: null, fire: false }
    this.remotePick = null
    this.seen = -1
    this.seq = 0
    this.endless = this.paused = false
    this.post.grey = 0
    this.slowmo = this.stop = this.trauma = 0
    this.state = 'play'
    this.hp()
    this.hud.boss(null)
    this.hud.combo(0)
    this.hud.arm(null)
    this.hud.wait(false)
    this.hud.mate(null)
    if (mode === 'guest') return
    if (mode === 'host') this.link?.send(['start', hs.map((x) => x.id), level, this.world.layout()])
    this.nextWave()
  }

  /** 친구가 나가면 남은 사람이 이어서 합니다. */
  dropMate() {
    this.link = null
    if (this.mode !== 'host') return
    const gone = this.players.filter((p) => p !== this.local)
    for (const p of gone) this.leave(p)
    this.players = [this.local]
    this.me = this.local
    this.mode = 'solo'
    this.fx = this.raw
    this.hud.mate(null)
    this.hud.banner('친구가 나갔어요', '혼자서 계속할 수 있어요')
    for (const s of this.shots) if (s.owner && gone.includes(s.owner)) s.owner = this.local
    const pick = this.remotePick
    this.remotePick = null
    if (this.state === 'play' && this.local.hp <= 0) this.local.hp = this.local.max * 0.5
    this.hp()
    pick?.('')
  }

  menu() {
    this.wipe()
    this.world.reset()
    this.state = 'menu'
    this.mode = 'solo'
    this.fx = this.raw
    this.post.grey = 0
    this.snd.mood = 0
    this.hud.boss(null)
    this.setHero(this.local.hero)
  }

  goEndless() {
    this.endless = true
    this.state = 'play'
    this.offer()
  }

  private nextWave() {
    this.wave++
    this.state = 'play'
    this.queue = waveFoes(this.wave)
    // 둘이면 적도 조금 더 옵니다.
    if (this.players.length > 1) this.queue.push(...this.queue.filter((f, i) => f !== 'boss' && i % 3 === 0))
    this.spawnT = 1.5
    this.clearT = -1
    this.world.regrow()
    this.emit('regrow')
    this.pulse(1)
    for (const p of this.players) if (p.hp <= 0) this.revive(p)
    const boss = this.queue.includes('boss')
    this.mood(boss ? 2 : 1)
    this.sfx('wave')
    this.banner(boss ? '거암왕 등장' : `웨이브 ${this.wave}`, boss ? '바닥의 빨간 표시를 피하세요' : this.wave === 1 ? '몰려오는 돌멩이들을 물리치세요' : this.wave === 5 ? '커다란 녀석이 둘이나 와요' : '')
  }

  private pulse(k: number) { this.world.pulse(k); this.emit('pulse', k) }

  private revive(p: Player) {
    p.hp = Math.round(p.max * 0.5)
    p.rev = 0
    p.safe = 1.5
    p.ult = Math.max(p.ult, 0.3)
    const c = ELEM[p.hero.elem]
    this.fx.ground(G.ring, p.p.x, p.p.z, 4, 0.6, c.hot)
    this.fx.sparks(p.p.x, 0.5, p.p.z, 0, 0, 26, c.hot, 9, 1)
    this.fx.light(p.p.x, 2, p.p.z, c.hot, 24, 0.5)
    this.sfx('ready')
    this.as(p, () => this.hp())
  }

  private roll(p: Player): Upgrade[] {
    const pool = UPGRADES.filter((u) => (p.taken.get(u.id) ?? 0) < u.max), out: Upgrade[] = []
    while (out.length < 3 && pool.length) {
      const i = Math.floor(rand(pool.length)), u = pool[i]
      if (u.rare && Math.random() < 0.35) continue
      out.push(u)
      pool.splice(i, 1)
    }
    return out
  }

  private grow(p: Player, u: Upgrade) {
    const before = p.mods.hp, from = Math.max(0, p.hp)
    u.apply(p.mods)
    p.taken.set(u.id, (p.taken.get(u.id) ?? 0) + 1)
    p.max = Math.round(p.hero.hp * p.mods.hp)
    p.hp = p.mods.hp > before ? p.max : Math.min(p.max, from + p.max * 0.25)
    p.rev = 0
    this.as(p, () => this.hp())
    this.fitOrbs(p, p.mods.orbs * 2)
    const c = ELEM[p.hero.elem]
    this.fx.ground(G.ring, p.p.x, p.p.z, 4, 0.7, c.hot)
    this.fx.sparks(p.p.x, 0.4, p.p.z, 0, 0, 30, c.hot, 9, 1)
  }

  private fitOrbs(p: Player, n: number) {
    while (p.orbs.length < n) {
      const m = new THREE.Mesh(this.blob, this.shotMat.ice)
      m.scale.setScalar(0.22)
      this.scene.add(m)
      p.orbs.push(m)
    }
  }

  /** 영웅마다 룬을 하나씩 고릅니다. 한 기기면 차례로, 각자 기기면 동시에. */
  private offer() {
    this.state = 'pick'
    this.input.release()
    const remote = this.mode === 'host' ? this.players.find((p) => p !== this.local) : undefined
    const mine = this.players.filter((p) => p !== remote)
    let localDone = false, remoteDone = !remote
    const go = () => { if (localDone && remoteDone) { this.hud.wait(false); this.emit('go'); this.nextWave() } else if (localDone) this.hud.wait(true) }
    if (remote) {
      const list = this.roll(remote)
      if (list.length) {
        this.emit('pick', list.map((u) => u.id), [...remote.taken])
        this.remotePick = (id) => { this.remotePick = null; const u = list.find((x) => x.id === id); if (u) this.grow(remote, u); remoteDone = true; go() }
      } else remoteDone = true
    }
    const ask = (i: number) => {
      if (i >= mine.length) { localDone = true; go(); return }
      const p = mine[i], list = this.roll(p)
      if (!list.length) { ask(i + 1); return }
      this.hud.choose(list, p.taken, mine.length > 1 ? `${i + 1}P ${p.hero.name}, 룬을 고르세요` : '룬을 하나 고르세요', (u) => { this.grow(p, u); ask(i + 1) })
    }
    ask(0)
  }

  // ── 타격감 도구 ──────────────────────────────

  private shake(k: number, dx = 0, dz = 0) {
    if (k > 0.02) this.emit('sh', k, dx, dz)
    this.trauma = Math.min(1, this.trauma + k)
    this.kick.x += dx * k * 1.5
    this.kick.z += dz * k * 1.5
  }
  private freezeFrame(t: number) { this.stop = Math.max(this.stop, t) }
  private after(t: number, f: () => void) { const p = this.me; this.later.push({ t, f: () => this.as(p, f) }) }

  private num(x: number, y: number, z: number, text: string, css: string, size: number) {
    if (this.nums.length > 70) this.nums.shift()
    this.emit('n', x, y, z, text, css, size)
    this.nums.push({ x: x + rand(-0.35, 0.35), y, z, vx: rand(-1, 1), t: 0, life: size > 30 ? 0.95 : 0.65, text, css, size })
  }

  // ── 피해 ────────────────────────────────────

  hurt(e: Enemy, base: number, o: { dx?: number; dz?: number; kb?: number; elem: Elem; heavy?: boolean; proc?: boolean; quiet?: boolean; y?: number }) {
    if (e.dead || e.rise > 0.6) return
    const m = this.mods, me = this.me, dx = o.dx ?? 0, dz = o.dz ?? 0
    const crit = !o.quiet && Math.random() < m.crit
    let d = base * m.dmg * rand(0.92, 1.08) * (crit ? m.critMul : 1)
    if (e.shock > 0) d *= 1 + 0.25 * m.elem
    if (e.frozen > 0) d *= 1.4
    d = Math.round(d)
    e.hp -= d
    e.barT = 3
    e.idle = 0
    const arm = o.quiet ? null : me.arm
    const heavy = !!o.heavy || crit, y = o.y ?? Math.min(1.7, e.rig.h * 0.5), big = e.kind === 'boss' || e.kind === 'brute'
    if (o.quiet) {
      this.num(e.p.x, e.rig.h * e.scale, e.p.z, String(d), ELEM[o.elem].css, 15)
    } else {
      const hx = e.p.x - dx * e.r * 0.8, hz = e.p.z - dz * e.r * 0.8
      e.flash = big ? 0.4 : 0.85
      e.rig.u.uFlashC.value.setRGB(1.15, 1.08, 1)
      e.squash = heavy ? 1 : 0.6
      e.lastHit = heavy ? 0.1 : 0.05
      const kb = ((o.kb ?? 4) * (heavy ? 1.5 : 1) * (arm?.w.id === 'hammer' ? 1.3 + arm.lv * 0.15 : 1)) / FOES[e.kind].mass
      e.v.x += dx * kb
      e.v.z += dz * kb
      e.lean.x += dx * (big ? 0.12 : 0.5)
      e.lean.z += dz * (big ? 0.12 : 0.5)
      if (!big && heavy) { e.stun = Math.max(e.stun, 0.28); this.cancel(e) }
      this.fx.impact(hx, y, hz, dx, dz, o.elem, heavy)
      if (Math.random() < 0.6 || heavy) this.fx.debris(hx, y, hz, heavy ? 5 : 2, shardsOf(e.kind), dx, dz, heavy ? 7 : 4, big ? 0.22 : 0.14)
      this.num(e.p.x, e.rig.h * e.scale + 0.2, e.p.z, crit ? `${d}!` : String(d), crit ? '#ffe14d' : '#ffffff', crit ? 36 : heavy ? 29 : 21)
      this.sfx(heavy ? 'heavy' : 'hit')
      if (heavy) { this.freezeFrame(crit ? 0.055 : 0.04); this.shake(0.16, dx, dz); this.punch(0.35) } else this.shake(0.035, dx, dz)
      if (!me.ultOn) this.charge((d / 9000) * m.ult)
      if (o.elem === 'fire') { e.burn = 3; e.burnDps = Math.max(e.burnDps, base * 0.5 * m.elem) }
      if (o.elem === 'bolt') e.shock = 3
      // 덩굴: 얼지는 않고 느려지기만 합니다.
      if (o.elem === 'leaf' && e.frozen <= 0) e.chill = Math.max(e.chill, Math.min(0.95, 0.6 * m.elem * (big ? 0.6 : 1)))
      if (arm?.w.id === 'needle' && e.frozen <= 0) {
        e.chill += (0.07 + arm.lv * 0.05) * m.elem * (big ? 0.35 : 1)
        if (e.chill >= 1) this.freeze(e, big ? 0.6 : 1.3)
      }
      if (arm?.w.id === 'bell' && me.armCd <= 0 && Math.random() < 0.16 + arm.lv * 0.06) { me.armCd = 0.5; this.ringBolt(e.p.x, e.p.z, 110 + arm.lv * 70) }
      if (arm && me.plus >= 3 && me.wakeCd <= 0) this.wake(e, wakeOf(me.plus))
      if (o.elem === 'ice' && e.frozen <= 0) {
        e.chill += (heavy ? 0.5 : 0.34) * m.elem * (big ? 0.35 : 1)
        if (e.chill >= 1) this.freeze(e, big ? 0.9 : 1.9)
      }
    }
    if (e.kind === 'boss') this.boss(Math.max(0, e.hp / e.max))
    if (e.hp <= 0) this.die(e, dx, dz, o.elem, o.proc ?? true)
  }

  // ── 무기 ────────────────────────────────────

  /** 천둥 방울의 벼락 */
  private ringBolt(x: number, z: number, dmg: number) {
    this.after(0.06, () => {
      this.fx.bolt(x + rand(-1, 1), 10, z + rand(-1, 1), x, 0.2, z, ELEM.bolt.hot, 0.2, 0.22)
      this.fx.flash(x, 0.6, z, ELEM.bolt.hot, 2.4)
      this.fx.ground(G.ring, x, z, 2.6, 0.3, ELEM.bolt.mid)
      this.sfx('zap')
      for (const e of [...this.foes]) if (Math.hypot(e.p.x - x, e.p.z - z) < 2 + e.r) this.hurt(e, dmg, { elem: 'bolt', quiet: true, proc: false })
    })
  }

  /** 쓰러진 적이 무기를 떨어뜨릴지 정합니다. */
  private loot(kind: Foe, x: number, z: number) {
    const boss = kind === 'boss', big = kind === 'brute', w = Math.min(this.wave, 14)
    this.dry++
    if (this.state !== 'play' || this.drops.length >= 5) return
    if (!boss && Math.random() > (big ? 0.4 : 0.012 + this.dry * 0.006) * (this.players.length > 1 ? 1.3 : 1)) return
    this.dry = 0
    const r = Math.random(), lv = boss ? 4 : Math.min(4, (r < 0.004 * (w - 3) ? 4 : r < 0.022 * (w - 1) ? 3 : r < 0.1 + 0.05 * w ? 2 : 1) + (big ? 1 : 0))
    // 돌 속이나 섬 밖에 떨어지지 않게 밀어냅니다.
    for (const o of this.world.obstacles) {
      const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz) || 0.01, need = o.r + 1
      if (o.on && d < need) { x = o.x + (dx / d) * need; z = o.z + (dz / d) * need }
    }
    const l = Math.max(1, Math.hypot(x, z) / (ARENA - 1.5))
    this.drop(Math.floor(rand(WEAPONS.length)), lv, x / l, z / l)
  }

  private drop(i: number, lv: number, x: number, z: number, id = this.nextId++) {
    const w = WEAPONS[i], s = STARS[lv - 1]
    if (!w || !s) return
    this.emit('w', i, lv, x, z, id)
    const rig = makeRig(`w_${w.id}`), beam = new THREE.Mesh(this.beam, this.beamMat[lv - 1])
    beam.position.set(x, 0, z)
    beam.scale.y = 1.5 + lv * 1.9
    rig.root.scale.setScalar(1.35)
    this.scene.add(rig.root, beam)
    this.drops.push({ id, w, lv, x, z, t: 0, rig, beam, hold: 0 })
    this.quiet(() => {
      this.sfx('loot')
      if (lv < 3) return
      this.fx.ground(G.ring, x, z, 3 + lv, 0.7, [...s.glow])
      this.fx.light(x, 2, z, [...s.glow], 20, 0.6)
      this.fx.sparks(x, 0.6, z, 0, 0, 24, [...s.glow], 9, 1)
      if (lv === 4) { this.sfx('ready'); this.hud.banner(`전설 ${w.name}`, w.text) }
    })
  }

  private unDrop(d: Drop) { this.scene.remove(d.rig.root, d.beam); d.rig.mat.dispose() }

  private disarm(p: Player) {
    if (!p.arm) return
    this.scene.remove(p.arm.rig.root)
    p.arm.rig.mat.dispose()
    p.arm = null
  }

  /** 무기를 듭니다. 능력치는 방장(또는 혼자일 때)만 계산합니다. */
  private equip(p: Player, w: Weapon, lv: number) {
    if (p.arm && this.mode !== 'guest') p.arm.w.stat(p.mods, -p.arm.lv)
    if (this.mode !== 'guest') w.stat(p.mods, lv)
    this.disarm(p)
    const rig = makeRig(`w_${w.id}`), s = STARS[lv - 1], c: RGB = [...s.glow]
    this.scene.add(rig.root)
    p.arm = { w, lv, rig }
    p.squash = 0.6
    this.showArm(p)
    this.quiet(() => {
      this.sfx('equip')
      this.fx.ground(G.ring, p.p.x, p.p.z, 3, 0.5, c)
      this.fx.sparks(p.p.x, 1, p.p.z, 0, 0, 16, c, 8, 1)
      this.fx.light(p.p.x, 2, p.p.z, c, 14, 0.35)
    })
  }

  /** 줍기: 빈손이거나 별이 더 많으면 바로, 같은 무기면 별 +1(별이 둘 넘게 적으면 빼고), 별이 같으면 위에 잠깐 서 있을 때만 바꿉니다. 나머지는 강화 조각이 됩니다. */
  private touch(d: Drop, p: Player, dt: number): boolean {
    const a = p.arm && { w: p.arm.w, lv: p.arm.lv }, same = a?.w === d.w
    let lv = 0
    if (!a || d.lv > a.lv) lv = d.lv
    else if (same && a.lv < 4 && d.lv >= a.lv - 1) lv = a.lv + 1
    else if (!same && d.lv === a.lv && (d.hold += dt) < 0.8) return false
    else if (!same && d.lv === a.lv) lv = d.lv
    if (lv) {
      this.equip(p, d.w, lv)
      this.num(p.p.x, 3, p.p.z, `${d.w.name} ${'★'.repeat(lv)}`, STARS[lv - 1].css, 27)
    } else {
      this.as(p, () => this.charge(0.05 + d.lv * 0.02))
      this.sfx('pick')
      this.num(p.p.x, 3, p.p.z, `강화 조각 +${BITS[d.lv]}`, '#ffd84a', 20)
    }
    this.emit('wx', d.id, lv ? this.players.indexOf(p) : -1, lv)
    // 안 쓰는 무기와 바꾸고 남은 무기는 강화 조각이 됩니다.
    if (!lv) this.gain(p, BITS[d.lv])
    else if (a && !same) this.gain(p, BITS[a.lv])
    return true
  }

  private showArm(p: Player) {
    if (p !== this.local || !p.arm) return
    const w = p.arm.w
    this.hud.arm({ name: w.name, text: p.plus >= 3 ? w.wake : w.text, lv: p.arm.lv, plus: p.plus, k: p.bits / plusCost(p.plus) })
  }

  /** 강화 조각을 모읍니다. 실패는 없습니다. */
  private gain(p: Player, n: number) {
    p.bits += n
    const from = p.plus
    while (p.bits >= plusCost(p.plus)) { p.bits -= plusCost(p.plus); p.plus++; p.mods.dmg += PLUS_DMG }
    this.emit('up', this.players.indexOf(p), p.plus, p.bits)
    this.showArm(p)
    if (p.plus === from || !p.arm) return
    const c: RGB = [...STARS[p.arm.lv - 1].glow], { x, z } = p.p, woke = wakeOf(p.plus) > wakeOf(from)
    this.sfx('ready')
    this.sfx('equip')
    this.after(0.25, () => this.num(x, 3.4, z, `강화 +${p.plus}!`, '#ffd84a', 34))
    this.fx.ground(G.ring, x, z, woke ? 7 : 4, 0.7, c)
    this.fx.sparks(x, 1.2, z, 0, 0, woke ? 44 : 22, c, 10, 1)
    this.fx.light(x, 2.4, z, c, woke ? 34 : 18, 0.5)
    if (!woke) return
    this.fx.ripple(x, 0.8, z, 6, 1, 0.5)
    this.shake(0.3)
    this.banner(`${p.arm.w.name} 각성${wakeOf(p.plus) > 1 ? ` ${wakeOf(p.plus)}단계` : ''}`, p.arm.w.wake)
  }

  /** 각성한 무기의 기술. 맞힐 때마다가 아니라 잠깐씩 쉬었다 나옵니다. k는 1~3단계. */
  private wake(e: Enemy, k: number) {
    const me = this.me, { x, z } = e.p, id = me.arm?.w.id
    me.wakeCd = 1.9 - k * 0.3
    const others = (n: number) => this.foes.filter((q) => q !== e && !q.dead && q.rise <= 0.6 && Math.hypot(q.p.x - x, q.p.z - z) < 11).sort((a, b) => Math.hypot(a.p.x - x, a.p.z - z) - Math.hypot(b.p.x - x, b.p.z - z)).slice(0, n)
    if (id === 'hammer') this.after(0.05, () => {
      const r = 2.2 + k * 0.4
      this.fx.ground(G.ring, x, z, r * 1.3, 0.4, ELEM.fire.hot)
      this.fx.smoke(x, 0.2, z, 6, r * 0.7, [0.4, 0.33, 0.32], 1.2)
      this.fx.debris(x, 0.3, z, 8, [0x8f8388, 0x6b5f66], 0, 0, 7, 0.24)
      this.sfx('slam')
      this.blast(x, z, r, 90 + k * 60, 'rock', false, 9)
    })
    else if (id === 'needle') this.after(0.05, () => {
      const r = 2.1 + k * 0.4
      for (let i = 0; i < 5 + k * 2; i++) { const a = (i / (5 + k * 2)) * 6.283; this.fx.spike(x + Math.cos(a) * r * 0.7, z + Math.sin(a) * r * 0.7, rand(0.8, 1.5), 0.3, 0.7, Math.cos(a), Math.sin(a)) }
      this.fx.ground(G.frost, x, z, r * 1.2, 1.5, ELEM.ice.mid)
      this.sfx('ice')
      this.blast(x, z, r, 70 + k * 45, 'ice', false, 3)
    })
    else if (id === 'bell') others(1 + k).forEach((q, i) => this.after(i * 0.08, () => this.ringBolt(q.p.x, q.p.z, 130 + k * 60)))
    else if (id === 'ladle') this.after(0.05, () => {
      this.fx.explode(x, z, 1.8 + k * 0.3, 'leaf')
      this.sfx('leaf')
      this.blast(x, z, 2.1 + k * 0.3, 60 + k * 45, 'leaf', false, 3)
      for (const p of this.players) if (p.hp > 0) this.as(p, () => this.heal(p.max * 0.008 * k))
    })
    else if (id === 'fan') {
      const n = 1 + k
      for (let i = 0; i < n; i++) this.shot(me.p.x, me.p.z, me.face + (i - (n - 1) / 2) * 0.28, 25, { r: 0.6, life: 0.55, dmg: 100 + k * 40, elem: 'wind', pierce: 5, size: 0.45 })
      this.sfx('wind')
    } else {
      for (const q of others(1 + k)) { const dx = q.p.x - x, dz = q.p.z - z, d = Math.hypot(dx, dz) || 1; this.shot(x + (dx / d) * (e.r + 0.3), z + (dz / d) * (e.r + 0.3), Math.atan2(dx, dz), 27, { r: 0.5, life: 0.5, dmg: 140 + k * 60, elem: 'bolt', size: 0.3 }) }
      this.sfx('zap')
    }
  }

  private updateDrops(dt: number) {
    const t = this.fx.time
    this.drops = this.drops.filter((d) => {
      d.t += dt
      const up = clamp(d.t / 0.5, 0, 1), left = 25 - d.t
      d.rig.root.position.set(d.x, 1.05 + Math.sin(up * Math.PI) * 1.9 + Math.sin(t * 2.6 + d.id) * 0.1, d.z)
      d.rig.root.rotation.set(0.25, t * 1.9 + d.id, 0.35)
      d.rig.u.uGlow.value = 1.15 + Math.sin(t * 5) * 0.3
      d.rig.root.visible = d.beam.visible = left > 5 || Math.sin(t * 16) > -0.3
      if (d.lv > 1 && Math.random() < dt * d.lv * 3) this.raw.p(d.x + rand(-0.5, 0.5), rand(0.2, 1), d.z + rand(-0.5, 0.5), 0, rand(1, 2.5), 0, [...STARS[d.lv - 1].glow], { life: 0.9, size: 0.2 })
      if (this.mode === 'guest') return true
      let gone = false
      if (this.state === 'play' && d.t > 0.5) {
        const p = this.players.find((q) => q.hp > 0 && !q.leap && Math.hypot(q.p.x - d.x, q.p.z - d.z) < 1.35)
        if (p) gone = this.touch(d, p, dt)
        else d.hold = 0
      }
      if (!gone && left <= 0) { gone = true; this.emit('wx', d.id, -1, 0) }
      if (gone) this.unDrop(d)
      return !gone
    })
  }

  /** 든 무기가 어깨 옆에 떠서 공격할 때 함께 휘둘러집니다. */
  private poseArm(p: Player) {
    if (!p.arm) return
    const r = p.arm.rig, t = this.fx.time, f = p.face, sw = Math.sin(p.swing * Math.PI), sx = Math.sin(f), sz = Math.cos(f), side = -1.05 + sw * 0.35, ahead = -0.25 + sw * 1.1
    r.root.visible = p.hp > 0 && p.rig.root.visible
    r.root.position.set(p.p.x + sz * side + sx * ahead, p.p.y + 1.75 + Math.sin(t * 2.8) * 0.1, p.p.z - sx * side + sz * ahead)
    r.root.rotation.order = 'YXZ'
    r.root.rotation.set(0.15 + sw * 1.7, f, 0.3 - sw * 0.3)
    r.u.uGlow.value = 1 + p.arm.lv * 0.12 + Math.min(10, p.plus) * 0.07 + sw * 1.2
    r.root.scale.setScalar(0.95 + p.arm.lv * 0.07 + Math.min(10, p.plus) * 0.025)
    // 각성하면 무기 둘레에 빛이 돕니다.
    const k = wakeOf(p.plus)
    if (k && r.root.visible && Math.random() < 0.18 * k) { const a = rand(6.283), q = r.root.position; this.raw.p(q.x + Math.cos(a) * 0.5, q.y + rand(-0.5, 0.7), q.z + Math.sin(a) * 0.5, -Math.sin(a) * 1.6, rand(0.4, 1.4), Math.cos(a) * 1.6, [...STARS[p.arm.lv - 1].glow], { life: 0.5, size: 0.22 }) }
  }

  private freeze(e: Enemy, t: number) {
    e.frozen = t
    e.chill = 0
    this.cancel(e)
    this.sfx('freeze')
    for (let i = 0; i < 5; i++) { const a = rand(6.28); this.fx.spike(e.p.x + Math.cos(a) * e.r, e.p.z + Math.sin(a) * e.r, rand(0.5, 1) * e.rig.h * 0.5, 0.35, t, Math.cos(a), Math.sin(a)) }
    this.fx.ground(G.frost, e.p.x, e.p.z, e.r * 2.6, t + 1, ELEM.ice.mid)
  }

  private cancel(e: Enemy) { e.act?.g?.end(); e.act = null }

  private die(e: Enemy, dx: number, dz: number, elem: Elem, proc: boolean) {
    e.dead = true
    this.cancel(e)
    const { x, z } = e.p, big = e.kind === 'brute', boss = e.kind === 'boss', c = ELEM[elem], ice = e.frozen > 0
    this.kills++
    this.combo++
    this.comboT = 2.6
    this.bestCombo = Math.max(this.bestCombo, this.combo)
    this.score += FOES[e.kind].score * (1 + Math.floor(this.combo / 10) * 0.5) * this.wave
    this.hud.combo(this.combo)
    const pal = ice ? [0xc8efff, 0x8fd0f5, 0xeafaff] : shardsOf(e.kind)
    this.fx.debris(x, e.rig.h * 0.45, z, boss ? 90 : big ? 34 : 13, pal, dx, dz, boss ? 15 : big ? 11 : 8, boss ? 0.75 : big ? 0.42 : 0.28, 1.6)
    this.fx.flash(x, e.rig.h * 0.45, z, c.hot, big ? 5 : 2.6)
    this.fx.sparks(x, e.rig.h * 0.4, z, dx * 0.6, dz * 0.6, big ? 34 : 14, c.hot, 13, 0.9, 0.34)
    this.fx.smoke(x, 0.5, z, big ? 9 : 4, e.r * 1.3, [0.22, 0.17, 0.22], big ? 2 : 1.2)
    this.fx.ground(G.ring, x, z, e.r * 3.4, 0.35, c.mid)
    this.fx.light(x, 1.4, z, c.hot, big ? 45 : 18, 0.28)
    this.sfx(ice ? 'freeze' : 'kill')
    this.freezeFrame(big ? 0.12 : 0.035)
    this.shake(big ? 0.55 : 0.12, dx, dz)
    for (let i = boss ? 24 : big ? 8 : Math.random() < 0.75 ? 2 : 1; i--;) this.mote(x, z, false)
    if (Math.random() < (big ? 1 : 0.055)) this.mote(x, z, true)
    this.loot(e.kind, x, z)
    const me = this.me
    if (this.mods.leech) this.heal(me.max * 0.012 * this.mods.leech)
    if (ice) this.after(0.03, () => this.blast(x, z, 2.5, 190, 'ice', false))
    if (proc && this.mods.boomKill) this.after(0.09, () => { this.fx.explode(x, z, 2.3, me.hero.elem); this.sfx('boom'); this.blast(x, z, 2.5, 150 * this.mods.boomKill, me.hero.elem, false) })
    this.dispose(e)
    if (boss) this.bossDown(x, z)
  }

  private bossDown(x: number, z: number) {
    this.boss(null)
    this.slowmo = 1.5
    this.freezeFrame(0.25)
    this.shake(1)
    this.punch(1)
    for (let i = 0; i < 7; i++) this.after(0.1 + i * 0.13, () => { this.fx.explode(x + rand(-3, 3), z + rand(-3, 3), rand(2, 4), i % 2 ? 'void' : 'fire'); this.sfx('boom'); this.shake(0.35) })
    for (const s of this.shots) if (s.foe) s.life = 0
    for (const e of [...this.foes]) if (!e.dead) this.hurt(e, 99999, { elem: 'void', proc: false })
    this.queue = []
  }

  private dispose(e: Enemy) { e.act?.g?.end(); this.scene.remove(e.rig.root); e.rig.mat.dispose() }

  private blast(x: number, z: number, r: number, dmg: number, elem: Elem, heavy: boolean, kb = 9) {
    for (const e of [...this.foes]) {
      const dx = e.p.x - x, dz = e.p.z - z, d = Math.hypot(dx, dz)
      if (d < r + e.r) this.hurt(e, dmg, { dx: dx / (d || 1), dz: dz / (d || 1), kb, elem, heavy, proc: false })
    }
    for (const o of this.world.obstacles) if (o.on && o.hp < 1e9 && Math.hypot(o.x - x, o.z - z) < r + o.r) this.smash(o, dmg * 2)
  }

  private smash(o: Obstacle, dmg: number) {
    if (!o.on || o.hp > 1e9) return
    o.hp -= dmg
    o.shake = 1
    if (o.hp > 0) return
    this.emit('ob', this.world.obstacles.indexOf(o))
    o.on = false
    o.mesh.visible = false
    if (o.kind === 'crystal') {
      this.fx.explode(o.x, o.z, 3.1, 'fire')
      this.fx.debris(o.x, 0.8, o.z, 12, [0xff8a2a, 0xffc060], 0, 0, 10, 0.26, 2)
      this.sfx('boom')
      this.shake(0.3)
      this.freezeFrame(0.04)
      this.after(0.07, () => this.blast(o.x, o.z, 3.3, 420, 'fire', true, 13))
    } else {
      this.fx.debris(o.x, 1.3, o.z, 26, [0xa79a9c, 0x8f8388, 0xb8aaa4], 0, 0, 9, 0.48)
      this.fx.smoke(o.x, 0.9, o.z, 12, 1.8, [0.34, 0.3, 0.31], 2)
      this.sfx('slam')
      this.shake(0.3)
    }
  }

  private heal(v: number) {
    const me = this.me
    if (me.hp >= me.max || me.hp <= 0) return
    me.hp = Math.min(me.max, me.hp + v)
    this.hp()
  }

  private charge(k: number) {
    const me = this.me
    if (me.ult >= 1) return
    me.ult = Math.min(1, me.ult + k)
    if (me.ult >= 1) { this.sfx('ready'); this.fx.ground(G.ring, me.p.x, me.p.z, 2.6, 0.5, ELEM[me.hero.elem].hot) }
  }

  hitMe(dmg: number, x: number, z: number) {
    const me = this.me
    if (this.state !== 'play' || me.safe > 0 || me.roll > 0 || me.leap || me.hp <= 0) return
    const d = Math.round(dmg * LEVELS[this.level].dmg * (this.players.length > 1 ? 1.2 : 1) * (1 + (this.wave - 1) * 0.05) * rand(0.95, 1.05)), l = Math.hypot(me.p.x - x, me.p.z - z) || 1
    const dx = (me.p.x - x) / l, dz = (me.p.z - z) / l
    me.hp = Math.max(0, me.hp - d)
    me.safe = 0.4
    me.v.x += dx * 7
    me.v.z += dz * 7
    me.squash = 1
    me.rig.u.uFlash.value = 1
    me.rig.u.uFlashC.value.setRGB(2, 0.35, 0.3)
    this.num(me.p.x, 2.5, me.p.z, `-${d}`, '#ff5a4d', 27)
    this.fx.sparks(me.p.x, 1.1, me.p.z, dx, dz, 12, [4, 0.7, 0.4], 10)
    if (me === this.local || this.mode === 'duo') this.post.hurt = 1
    else this.emit('hurt')
    this.shake(me === this.local ? 0.38 : 0.2, dx, dz)
    this.freezeFrame(0.05)
    this.sfx('hurt')
    this.hp()
    if (me.hp <= 0) { if (this.alive().length) this.fall(); else this.lose() }
  }

  /** 둘 중 하나만 쓰러졌을 때: 친구가 옆에 서 있으면 일어납니다. */
  private fall() {
    const me = this.me, { x, z } = me.p
    me.rev = me.storm = me.roll = 0
    me.leap = null
    me.ultOn = false
    me.v = { x: 0, z: 0 }
    this.fx.smoke(x, 0.4, z, 8, 1.2, [0.4, 0.34, 0.35], 1.3)
    this.shake(0.5)
    this.sfx('lose')
    this.banner(`${me.hero.name} 쓰러짐`, '친구 곁에 잠깐 서 있으면 일으킬 수 있어요')
  }

  private help(dt: number) {
    for (const p of this.players) {
      if (p.hp > 0) continue
      const by = this.alive().some((q) => Math.hypot(q.p.x - p.p.x, q.p.z - p.p.z) < 2.4)
      p.rev = clamp(p.rev + (by ? dt / 2 : -dt / 4), 0, 1)
      if (by && Math.random() < dt * 20) { const a = rand(6.283); this.fx.sparks(p.p.x + Math.cos(a), 0.2, p.p.z + Math.sin(a), 0, 0, 1, [0.8, 3, 1.2], 5, 0.3) }
      if (p.rev >= 1) { this.revive(p); this.fx.ground(G.ring, p.p.x, p.p.z, 3, 0.5, [0.8, 2.6, 1]) }
    }
  }

  private lose() {
    const me = this.me, { x, z } = me.p
    this.state = 'over'
    this.input.release()
    this.slowmo = 1.2
    for (const p of this.players) { p.rig.root.visible = false; p.ring?.end() }
    this.fx.debris(x, 1, z, 22, shardsOf(me.hero.id), 0, 0, 9, 0.28, 0.6)
    this.fx.explode(x, z, 2.5, me.hero.elem)
    this.shake(0.8)
    this.sfx('boom')
    this.after(0.8, () => { this.sfx('lose'); this.mood(0); this.finish(false) })
  }

  private finish(win: boolean) {
    const s = { wave: this.wave, score: Math.round(this.score), kills: this.kills, time: this.time, combo: this.bestCombo }
    this.emit('over', win, s)
    this.hud.over(win, s)
  }

  // ── 영웅 기술 ────────────────────────────────

  private nearest(x: number, z: number, max: number, skip?: Set<number>): Enemy | null {
    let best: Enemy | null = null, bd = max
    for (const e of this.foes) {
      if (e.dead || e.rise > 0.6 || skip?.has(e.id)) continue
      const d = Math.hypot(e.p.x - x, e.p.z - z) - e.r
      if (d < bd) { bd = d; best = e }
    }
    return best
  }

  /** 적이 움직일 곳을 내다본 조준 각도 */
  private lead(t: Enemy) {
    const p = this.me.p, d = Math.hypot(t.p.x - p.x, t.p.z - p.z), k = ({ jjireu: 0, dudung: 0, saerok: d / 19, narae: d / 21 } as Partial<Record<string, number>>)[this.me.hero.id] ?? d / 24
    return Math.atan2(t.p.x + t.v.x * k - p.x, t.p.z + t.v.z * k - p.z)
  }

  private shot(x: number, z: number, a: number, speed: number, o: ShotOpt, id = this.nextId++) {
    this.emit('s', x, z, a, speed, o, id)
    const ice = o.elem === 'ice' && !o.foe, m = new THREE.Mesh(ice ? this.icicle : o.back === undefined ? this.blob : this.wheel, this.shotMat[o.elem]), s = o.size ?? 0.2
    m.scale.setScalar(s)
    m.rotation.y = a
    const y = o.y ?? 1
    m.position.set(x, y, z)
    this.scene.add(m)
    this.shots.push({ x, y, z, vx: Math.sin(a) * speed, vz: Math.cos(a) * speed, r: o.r, life: o.life, dmg: o.dmg, elem: o.elem, foe: !!o.foe, pierce: o.pierce ?? 0, hit: new Set(), heavy: !!o.heavy, mesh: m, puff: 0, id, owner: o.foe ? null : o.back === undefined ? this.me : (this.players[o.back] ?? this.me), burst: o.burst ?? 0, back: o.back !== undefined, turned: false, full: o.life })
  }

  /** 잠깐 어질어질하게 합니다. 큰 적은 짧게, 보스는 걸리지 않습니다. */
  private daze(e: Enemy, t: number) {
    if (e.dead || e.kind === 'boss') return
    this.cancel(e)
    e.stun = Math.max(e.stun, t * this.mods.elem * (e.kind === 'brute' ? 0.5 : 1))
    for (let i = 0; i < 4; i++) this.fx.flash(e.p.x + Math.cos(i * 1.571) * 0.6, e.rig.h + 0.35, e.p.z + Math.sin(i * 1.571) * 0.6, [3, 2.4, 0.7], 0.8)
  }

  /** 씨앗이 터집니다. */
  private pop(s: Shot) {
    const c = ELEM.leaf
    this.fx.ground(G.ring, s.x, s.z, s.burst * 1.25, 0.35, c.hot)
    this.fx.flash(s.x, 0.8, s.z, c.hot, s.burst)
    this.fx.sparks(s.x, 0.5, s.z, 0, 0, 10, c.hot, 8, 1, 0.3)
    this.fx.debris(s.x, 0.5, s.z, s.heavy ? 10 : 6, PETALS, 0, 0, 5, 0.17, 0.4)
    this.sfx('leaf')
    this.blast(s.x, s.z, s.burst, s.dmg, 'leaf', s.heavy, 4)
  }

  private attack() {
    this.fine = true
    this.strikeOut()
    this.fine = false
  }
  private strikeOut() {
    const me = this.me, h = me.hero, m = this.mods, a = me.face, sx = Math.sin(a), sz = Math.cos(a)
    me.cd = h.every / m.rate
    me.combo = (me.combo + 1) % 3
    const heavy = me.combo === 0, c = ELEM[h.elem], x = me.p.x + sx * 0.95, z = me.p.z + sz * 0.95
    me.recoil = heavy ? 1.5 : 1
    me.swing = 1
    me.v.x -= sx * (heavy ? 3.4 : 1.1)
    me.v.z -= sz * (heavy ? 3.4 : 1.1)
    this.fx.flash(x, 1.05, z, c.hot, heavy ? 2 : 1.3)
    this.fx.light(x, 1.4, z, c.hot, heavy ? 18 : 10, 0.13)
    this.shake(heavy ? 0.1 : 0.03, -sx, -sz)
    if (h.id === 'gudeul') {
      const n = (heavy ? 9 : 6) + m.multi * 2, w = heavy ? 0.95 : 0.7
      for (let i = 0; i < n; i++) this.shot(x, z, a + lerp(-w / 2, w / 2, n > 1 ? i / (n - 1) : 0.5) + rand(-0.04, 0.04), rand(19, 24), { r: 0.34, life: h.range / 22, dmg: h.dmg * (heavy ? 1.35 : 1), elem: 'fire', heavy: heavy && i % 3 === 0, size: rand(0.14, 0.22) })
      this.fx.ground(G.cone, me.p.x, me.p.z, heavy ? 5.6 : 4.2, 0.3, c.mid, { rot: a, p: w * 0.72 })
      for (let i = 0; i < (heavy ? 16 : 8); i++) { const q = a + rand(-w / 2, w / 2), s = rand(5, 15); this.fx.p(x, 0.9, z, Math.sin(q) * s, rand(0.2, 1.8), Math.cos(q) * s, c.mid, { life: rand(0.22, 0.42), size: 0.5, grow: 1.5, kind: FIRE, drag: 3, add: 0.4 }) }
      this.sfx('fire')
    } else if (h.id === 'buru') {
      const n = 1 + m.multi
      for (let i = 0; i < n; i++) this.shot(x, z, a + (i - (n - 1) / 2) * 0.14, heavy ? 30 : 25, { r: heavy ? 0.6 : 0.4, life: h.range / 25, dmg: h.dmg * (heavy ? 1.7 : 1) * (n > 1 ? 0.8 : 1), elem: 'ice', pierce: heavy ? 99 : 3, heavy, size: heavy ? 1.35 : 0.85 })
      for (let i = 0; i < 6; i++) this.fx.p(x, 1, z, sx * rand(2, 8) + rand(-2, 2), rand(0, 2), sz * rand(2, 8) + rand(-2, 2), [0.5, 0.7, 0.85], { life: 0.45, size: 0.4, grow: 0.9, kind: SMOKE, add: 0.4, drag: 4 })
      this.sfx('ice')
    } else if (h.id === 'saerok') {
      const n = (heavy ? 3 : 2) + m.multi, w = 0.16 * (n - 1)
      for (let i = 0; i < n; i++) this.shot(x, z, a + lerp(-w / 2, w / 2, n > 1 ? i / (n - 1) : 0.5), 19, { r: 0.42, life: h.range / 19, dmg: h.dmg * (heavy ? 1.3 : 1), elem: 'leaf', heavy, size: heavy ? 0.34 : 0.26, burst: heavy ? 2.4 : 1.9 })
      this.fx.debris(x, 1, z, 3, PETALS, sx, sz, 4, 0.13)
      this.sfx('leaf')
    } else if (h.id === 'narae') {
      const n = 1 + m.multi + (heavy ? 1 : 0)
      for (let i = 0; i < n; i++) this.shot(x, z, a + (i - (n - 1) / 2) * 0.3, 21, { r: heavy ? 0.75 : 0.6, life: (h.range / 21) * 2, dmg: h.dmg * (heavy ? 1.25 : 1) * (n > 1 ? 0.8 : 1), elem: 'wind', pierce: 999, heavy, size: heavy ? 0.85 : 0.68, back: this.players.indexOf(me) })
      this.sfx('wind')
    } else if (h.id === 'dudung') {
      // 탄 없이 눈앞을 바로 때립니다. 세 번째는 둘레 전체.
      const reach = (heavy ? 4.9 : h.range) * (1 + m.multi * 0.13), half = heavy ? Math.PI : 0.95, dm = h.dmg * (heavy ? 1.25 : 1) * (1 + m.multi * 0.15)
      this.fx.ground(G.cone, me.p.x, me.p.z, reach * 1.1, 0.32, c.mid, { rot: a, p: heavy ? 4 : 1.1 })
      this.fx.ground(G.ring, heavy ? me.p.x : x, heavy ? me.p.z : z, heavy ? reach * 1.2 : 2.2, 0.34, c.hot)
      if (heavy) { this.fx.ripple(me.p.x, 0.8, me.p.z, reach, 1, 0.35); this.fx.smoke(me.p.x, 0.2, me.p.z, 7, 2, [0.36, 0.28, 0.3], 1.2); this.shake(0.2) }
      for (const e of [...this.foes]) {
        const ex = e.p.x - me.p.x, ez = e.p.z - me.p.z, d = Math.hypot(ex, ez) || 1
        if (d - e.r > reach || (d > 1.4 && Math.abs(angDiff(Math.atan2(ex, ez), a)) > half)) continue
        this.hurt(e, dm, { dx: ex / d, dz: ez / d, kb: heavy ? 11 : 6, elem: 'drum', heavy })
        if (heavy) this.daze(e, 0.9)
      }
      for (const o of this.world.obstacles) { const ex = o.x - me.p.x, ez = o.z - me.p.z; if (o.on && Math.hypot(ex, ez) - o.r < reach && Math.abs(angDiff(Math.atan2(ex, ez), a)) < half) this.smash(o, dm) }
      this.sfx('drum')
    } else {
      // 조준 방향에서 가장 가까운 적을 찾아 번개를 이어 붙입니다.
      let t: Enemy | null = null, bs = Infinity
      for (const e of this.foes) {
        if (e.dead || e.rise > 0.6) continue
        const ex = e.p.x - me.p.x, ez = e.p.z - me.p.z, d = Math.hypot(ex, ez), off = Math.abs(angDiff(Math.atan2(ex, ez), a))
        if (d - e.r > h.range || off > 0.55 + e.r / Math.max(d, 0.5)) continue
        const s = d + off * 7
        if (s < bs) { bs = s; t = e }
      }
      this.sfx('zap')
      let fx = x, fy = 1.35, fz = z
      if (!t) {
        const ex = me.p.x + sx * h.range, ez = me.p.z + sz * h.range
        this.fx.bolt(fx, fy, fz, ex, 0.2, ez, c.mid, 0.2, 0.14)
        this.fx.sparks(ex, 0.3, ez, 0, 0, 6, c.hot, 6)
        for (const o of this.world.obstacles) { const q = (o.x - me.p.x) * sx + (o.z - me.p.z) * sz; if (o.on && q > 0 && q < h.range && Math.abs((o.x - me.p.x) * sz - (o.z - me.p.z) * sx) < o.r + 0.4) this.smash(o, h.dmg * 1.5) }
        return
      }
      const seen = new Set<number>()
      let left = 3 + m.multi * 2 + (heavy ? 2 : 0), dm = h.dmg * (heavy ? 1.7 : 1)
      const hop = () => {
        if (!t || left-- <= 0) return
        seen.add(t.id)
        const ty = Math.min(1.5, t.rig.h * 0.5), tx = t.p.x, tz = t.p.z, l = Math.hypot(tx - fx, tz - fz) || 1
        this.fx.bolt(fx, fy, fz, tx, ty, tz, c.mid, heavy ? 0.5 : 0.32, 0.2)
        this.hurt(t, dm, { dx: (tx - fx) / l, dz: (tz - fz) / l, kb: 4.5, elem: 'bolt', heavy, y: ty })
        for (const o of this.world.obstacles) if (o.kind === 'crystal' && o.on && Math.hypot(o.x - tx, o.z - tz) < 2) this.smash(o, 99)
        fx = tx; fy = ty; fz = tz
        dm *= 0.88
        t = this.nearest(tx, tz, 5, seen)
        this.after(0.04, hop)
      }
      hop()
    }
  }

  private dodge() {
    const me = this.me
    if (this.state !== 'play' || this.paused || me.hp <= 0 || me.dodgeCd > 0 || me.roll > 0 || me.leap) return
    const l = Math.hypot(me.ctl.mx, me.ctl.my)
    me.rollDir = l > 0.15 ? { x: me.ctl.mx / l, z: me.ctl.my / l } : { x: Math.sin(me.face), z: Math.cos(me.face) }
    me.roll = 0.3
    me.dodgeCd = 1.7 / this.mods.dodge
    me.safe = Math.max(me.safe, 0.36)
    this.sfx('dodge')
    this.fx.smoke(me.p.x, 0.3, me.p.z, 6, 0.9, [0.4, 0.34, 0.35], 1)
    if (this.mods.dodgeBlast && this.mode !== 'guest') {
      const { x, z } = me.p
      this.after(0.22, () => { this.fx.explode(x, z, 2.7, me.hero.elem); this.sfx('boom'); this.shake(0.2); this.blast(x, z, 2.9, 260 * this.mods.dodgeBlast, me.hero.elem, true) })
    }
  }

  private ult() {
    const me = this.me, { x, z } = me.p
    if (this.state !== 'play' || this.paused || me.hp <= 0 || me.ult < 1 || me.leap || me.roll > 0) return
    me.ult = 0
    me.safe = 0.7
    const c = ELEM[me.hero.elem]
    this.fx.light(x, 2.5, z, c.hot, 22, 0.5)
    if (me === this.local) this.zoom = 1
    if (me.hero.id === 'gudeul') {
      const t = this.nearest(x + Math.sin(me.face) * 4, z + Math.cos(me.face) * 4, 7)
      const to = t ? { x: t.p.x, z: t.p.z } : { x: x + Math.sin(me.face) * 5, z: z + Math.cos(me.face) * 5 }
      const l = Math.hypot(to.x, to.z)
      if (l > ARENA - 1) { to.x *= (ARENA - 1) / l; to.z *= (ARENA - 1) / l }
      me.leap = { t: 0, from: { x, z }, to }
      me.ultOn = true
      this.fx.ground(G.warn, to.x, to.z, 5.4, 0.6, [2.4, 1.1, 0.3])
      this.fx.fire(x, 0.2, z, 18, 1.2, c.mid, 1.6, 5)
      this.sfx('dodge')
    } else if (me.hero.id === 'buru') {
      this.sfx('boom')
      this.sfx('freeze')
      this.freezeFrame(0.09)
      this.shake(0.75)
      this.punch(1)
      this.fx.ripple(x, 1, z, 10, 2, 0.7)
      this.fx.ground(G.ring, x, z, 9.6, 0.7, c.mid)
      this.fx.ground(G.frost, x, z, 9, 5, c.mid)
      this.fx.flash(x, 1, z, c.hot, 3.5)
      for (let k = 0; k < 4; k++) this.after(k * 0.055, () => {
        const r = 2 + k * 2
        for (let i = 0; i < 8 + k * 5; i++) { const a = (i / (8 + k * 5)) * 6.283 + rand(0.2), q = r + rand(-0.5, 0.5); this.fx.spike(x + Math.cos(a) * q, z + Math.sin(a) * q, rand(0.9, 2.2) + k * 0.25, rand(0.35, 0.65), rand(1.1, 1.7), Math.cos(a), Math.sin(a)) }
      })
      for (let i = 0; i < 26; i++) { const a = rand(6.283), s = rand(6, 19); this.fine = true; this.fx.p(x, 0.6, z, Math.cos(a) * s, rand(0, 2), Math.sin(a) * s, [0.34, 0.52, 0.68], { life: rand(0.5, 1), size: 0.8, grow: 1.8, kind: SMOKE, add: 0.1, drag: 2.6 }); this.fine = false }
      for (const e of [...this.foes]) {
        const dx = e.p.x - x, dz = e.p.z - z, d = Math.hypot(dx, dz)
        if (d > 9 + e.r || e.rise > 0.6) continue
        this.after(d * 0.022, () => { if (e.dead) return; this.hurt(e, 620, { dx: dx / (d || 1), dz: dz / (d || 1), kb: 5, elem: 'ice', heavy: true }); if (!e.dead) this.freeze(e, e.kind === 'boss' ? 1.2 : 2.8) })
      }
    } else if (me.hero.id === 'saerok') {
      this.sfx('ready')
      this.sfx('leaf')
      this.shake(0.3)
      this.fx.ground(G.ring, x, z, 8, 0.7, c.hot)
      this.fx.ground(G.portal, x, z, 6.2, 5.4, [0.1, 0.3, 0.04])
      this.fx.ground(G.foot, x, z, 6.2, 5.4, c.mid)
      for (let i = 0; i < 4; i++) this.fx.debris(x + rand(-3, 3), 0.4, z + rand(-3, 3), 9, PETALS, 0, 0, 8, 0.22, 0.5)
      this.blast(x, z, 6.2, 420, 'leaf', true, 7)
      for (let i = 1; i <= 10; i++) this.after(i * 0.5, () => {
        for (const p of this.players) if (p.hp > 0 && p.hp < p.max && Math.hypot(p.p.x - x, p.p.z - z) < 6.2) { const v = p.max * 0.05; this.as(p, () => this.heal(v)); this.num(p.p.x, 2.5, p.p.z, `+${Math.round(v)}`, '#86f09a', 18) }
        for (const e of [...this.foes]) if (Math.hypot(e.p.x - x, e.p.z - z) < 6.2 + e.r) { this.hurt(e, 95, { elem: 'leaf', quiet: true }); if (!e.dead && e.frozen <= 0) e.chill = Math.max(e.chill, 0.8) }
        for (let k = 0; k < 3; k++) { const a = rand(6.283), r = rand(1, 5.8), px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; this.fx.debris(px, 0.2, pz, 2, PETALS, 0, 0, 4, 0.18, 0.4); this.fx.sparks(px, 0.2, pz, 0, 0, 2, [0.8, 3, 1.1], 5, 0.4, 0.28) }
      })
    } else if (me.hero.id === 'narae') {
      const ex = x + Math.sin(me.face) * 4.5, ez = z + Math.cos(me.face) * 4.5, l = Math.max(1, Math.hypot(ex, ez) / (ARENA - 3)), tx = ex / l, tz = ez / l
      this.sfx('wind')
      this.sfx('dodge')
      this.shake(0.35)
      this.fx.ground(G.portal, tx, tz, 7.5, 3, [0.06, 0.36, 0.26])
      for (let i = 0; i < 26; i++) this.after(i * 0.1, () => {
        this.fine = true
        // 아래는 좁고 위로 갈수록 넓은 회오리 기둥
        for (let k = 0; k < 12; k++) {
          const h = (k / 12) * 4.6 + rand(0.1, 0.5), a = i * 1.3 + k * 2.4, r = 0.35 + h * 0.42, v = 5 + h
          if (k % 3) this.fx.p(tx + Math.cos(a) * r, h, tz + Math.sin(a) * r, -Math.sin(a) * v, 1.5, Math.cos(a) * v, [0.5, 0.95, 0.85], { life: 0.5, size: 0.8 + h * 0.16, grow: 0.7, kind: SMOKE, add: 0.15, drag: 3 })
          else this.fx.p(tx + Math.cos(a) * r, h, tz + Math.sin(a) * r, -Math.sin(a) * v * 2, 2, Math.cos(a) * v * 2, c.hot, { life: 0.35, size: 0.45, kind: SPARK })
        }
        this.fine = false
        if (i % 6 === 0) { this.sfx('wind'); this.fx.ripple(tx, 1.5, tz, 4, 0.7, 0.5) }
        for (const e of [...this.foes]) {
          const dx = tx - e.p.x, dz = tz - e.p.z, d = Math.hypot(dx, dz) || 1
          if (d > 7.5 + e.r || e.rise > 0 || e.kind === 'boss') { if (e.kind === 'boss' && d < 5 && i % 4 === 0) this.hurt(e, 130, { elem: 'wind', quiet: true }); continue }
          const s = Math.min(d * 5, 12) / (e.kind === 'brute' ? 2.2 : 1)
          this.cancel(e)
          e.stun = Math.max(e.stun, 0.2)
          e.v.x = (dx / d) * s - (dz / d) * s * 0.5
          e.v.z = (dz / d) * s + (dx / d) * s * 0.5
          if (i % 4 === 0 && d < 4) this.hurt(e, 130, { elem: 'wind', quiet: true })
        }
      })
      this.after(2.65, () => { this.fx.explode(tx, tz, 4, 'wind'); this.sfx('boom'); this.shake(0.5); this.punch(0.6); this.blast(tx, tz, 4.6, 520, 'wind', true, 15) })
    } else if (me.hero.id === 'dudung') {
      me.safe = 1.5
      for (let i = 0; i < 3; i++) this.after(i * 0.42, () => {
        if (me.hp <= 0) return
        const px = me.p.x, pz = me.p.z, r = 4.8 + i * 2
        me.squash = 1.3
        me.swing = 1
        this.fx.ground(G.ring, px, pz, r * 1.2, 0.55, c.hot)
        this.fx.ground(G.cone, px, pz, r, 0.4, c.mid, { p: 4 })
        this.fx.ripple(px, 0.8, pz, r * 1.3, 1.6, 0.5)
        this.fx.flash(px, 1.2, pz, c.hot, 3)
        this.fx.smoke(px, 0.2, pz, 10, r * 0.6, [0.36, 0.28, 0.3], 1.6)
        this.fx.debris(px, 0.2, pz, 10, [0x8f8388, 0x6b5f66], 0, 0, 8, 0.26)
        if (i === 2) this.fx.ground(G.lava, px, pz, r * 0.8, 3, c.mid)
        this.sfx('drum')
        this.sfx('slam')
        this.shake(0.5 + i * 0.15)
        this.freezeFrame(0.05)
        this.punch(0.6)
        this.blast(px, pz, r, 360 + i * 60, 'drum', true, 10)
        for (const e of this.foes) if (Math.hypot(e.p.x - px, e.p.z - pz) < r + e.r) this.daze(e, 1.3)
      })
    } else {
      me.storm = 2.4
      me.stormN = 0
      me.ultOn = true
      this.fx.ground(G.ring, x, z, 7, 0.6, c.hot)
      for (let i = 0; i < 6; i++) this.fx.bolt(x, 1.6, z, x + rand(-5, 5), 9, z + rand(-5, 5), c.mid, 0.4, 0.3)
      this.sfx('thunder')
      this.shake(0.4)
    }
  }

  private slam() {
    const me = this.me, { x, z } = me.p
    me.leap = null
    me.ultOn = false
    me.safe = 0.35
    me.squash = 1.5
    me.p.y = 0
    this.fx.explode(x, z, 5, 'fire')
    this.fx.ground(G.lava, x, z, 6.2, 5, ELEM.fire.hot)
    this.fx.debris(x, 0.3, z, 34, [0x8f8388, 0x6b5f66, 0xff8a2a], 0, 0, 13, 0.4, 1.4)
    for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283; this.fx.fire(x + Math.cos(a) * 3, 0.1, z + Math.sin(a) * 3, 3, 0.7, ELEM.fire.mid, 1.7, 6) }
    this.sfx('boom')
    this.sfx('slam')
    this.shake(1)
    this.punch(1)
    this.freezeFrame(0.11)
    this.blast(x, z, 5.6, 980, 'fire', true, 17)
    for (let i = 1; i <= 6; i++) this.after(i * 0.45, () => { for (const e of [...this.foes]) if (Math.hypot(e.p.x - x, e.p.z - z) < 5.6 + e.r) this.hurt(e, 70, { elem: 'fire', quiet: true }); this.fx.fire(x + rand(-4, 4), 0.1, z + rand(-4, 4), 4, 0.6, ELEM.fire.mid, 1.1, 3) })
  }

  private strike(x: number, z: number) {
    const c = ELEM.bolt
    this.fx.bolt(x + rand(-2, 2), 17, z + rand(-2, 2), x, 0, z, c.mid, 0.85, 0.24)
    this.fx.bolt(x + rand(-3, 3), 15, z + rand(-3, 3), x, 0, z, c.mid, 0.4, 0.3)
    this.fx.flash(x, 0.7, z, c.hot, 3.6)
    this.fx.light(x, 2, z, c.hot, 24, 0.25)
    this.fx.ground(G.ring, x, z, 3.2, 0.4, c.mid)
    this.fx.ground(G.scorch, x, z, 2, 5, c.hot)
    this.fx.sparks(x, 0.3, z, 0, 0, 20, c.hot, 15, 1, 0.36)
    this.fx.ripple(x, 0.5, z, 3, 0.8, 0.3)
    this.sfx('thunder')
    this.shake(0.3)
    this.blast(x, z, 2.5, 330, 'bolt', true, 8)
  }

  // ── 적 ──────────────────────────────────────

  spawn(kind: Foe, x?: number, z?: number) {
    const d = FOES[kind], lv = LEVELS[this.level]
    let px = x ?? 0, pz = z ?? 0
    if (x === undefined) for (let i = 0; i < 20; i++) {
      const a = rand(6.283), r = kind === 'boss' ? 7 : rand(9, 17)
      px = Math.cos(a) * r; pz = Math.sin(a) * r
      if (this.players.every((p) => Math.hypot(px - p.p.x, pz - p.p.z) > 7)) break
    }
    const q = { x: px, z: pz }
    this.world.collide(q, d.r)
    const rig = makeRig(kind), hp = Math.round(d.hp * lv.hp * (this.players.length > 1 ? (kind === 'boss' ? 2.6 : 1.8) : 1) * (1 + (this.wave - 1) * 0.13) * (kind === 'boss' ? 1 / 2.17 * (1 + Math.max(0, this.wave - 10) * 0.14) : 1))
    rig.root.visible = false
    this.scene.add(rig.root)
    const e: Enemy = {
      id: this.nextId++, kind, rig, p: new THREE.Vector3(q.x, 0, q.z), v: { x: 0, z: 0 }, hp, max: hp, r: d.r, face: 0, scale: kind === 'boss' ? 1 : rand(0.94, 1.1),
      rise: kind === 'boss' ? 2 : 1.15, stun: 0, act: null, cd: rand(0.3, 1.3), walk: rand(6), burn: 0, burnDps: 0, burnTick: 0, chill: 0, frozen: 0, shock: 0,
      flash: 0, squash: 0, lean: { x: 0, z: 0 }, dead: false, dmg: d.dmg, pat: 0, rage: false, barT: 0, lastHit: 0, idle: 0, tx: q.x, tz: q.z,
    }
    this.foes.push(e)
    this.fx.ground(G.portal, q.x, q.z, d.r * 2.5, kind === 'boss' ? 2.4 : 1.5, ELEM.void.mid)
    if (kind === 'boss') { this.boss(1); this.shake(0.5); this.sfx('slam') }
  }

  private act(e: Enemy, k: string, len: number, o: Partial<Act> = {}) { e.act = { k, t: 0, len, x: e.p.x, z: e.p.z, dx: Math.sin(e.face), dz: Math.cos(e.face), ...o } }

  private hitAll(dmg: number, x: number, z: number, r: number) { for (const p of this.players) if (Math.hypot(x - p.p.x, z - p.p.z) < r) this.as(p, () => this.hitMe(dmg, x, z)) }

  private foeSlam(x: number, z: number, r: number, dmg: number, e: Elem) {
    this.fx.explode(x, z, r * 0.8, e)
    this.fx.ground(G.lava, x, z, r, 2.6, ELEM[e].mid)
    this.fx.debris(x, 0.3, z, 14, [0x8f8388, 0x6b5f66], 0, 0, 9, 0.34)
    this.sfx('slam')
    this.shake(clamp(0.7 - Math.hypot(x - this.me.p.x, z - this.me.p.z) * 0.04, 0.1, 0.6))
    this.hitAll(dmg, x, z, r + 0.35)
    for (const o of this.world.obstacles) if (o.on && Math.hypot(o.x - x, o.z - z) < r + o.r) this.smash(o, 700)
  }

  private brain(e: Enemy, dt: number) {
    const me = this.me.p, dx = me.x - e.p.x, dz = me.z - e.p.z, d = Math.hypot(dx, dz) || 1, want = Math.atan2(dx, dz), def = FOES[e.kind]
    const slow = LEVELS[this.level].speed * (1 - Math.min(0.6, e.chill * 0.55)), a = e.act
    e.cd -= dt * slow
    const turn = (k: number) => { e.face += angDiff(want, e.face) * damp(k, dt) }
    const go = (x: number, z: number, s: number) => {
      // 가는 길을 바위가 막으면 가까운 쪽으로 돌아갑니다.
      for (const o of s ? this.world.obstacles : []) {
        if (!o.on) continue
        const ox = o.x - e.p.x, oz = o.z - e.p.z, l = Math.hypot(ox, oz) || 1, gap = l - o.r - e.r
        if (gap > 0.9 || (ox * x + oz * z) / l < 0.35 || l > d + o.r) continue
        const c = ox * z - oz * x, side = Math.abs(c) < 0.15 ? (e.id % 2 ? 1 : -1) : Math.sign(c)
        x = (-oz / l) * side - (ox / l) * 0.15
        z = (ox / l) * side - (oz / l) * 0.15
        break
      }
      const k = damp(9, dt); e.v.x += (x * s * slow - e.v.x) * k; e.v.z += (z * s * slow - e.v.z) * k
    }
    if (this.state !== 'play') { if (a) this.cancel(e); go(0, 0, 0); return }
    if (!a) {
      turn(8)
      const near = d - e.r
      if (e.kind === 'pebble') {
        if (near < 1.5 && e.cd <= 0) this.act(e, 'bite', 0.42)
        else go(dx / d, dz / d, near > 1 ? def.speed : 0)
      } else if (e.kind === 'spitter') {
        // 오래 맞지 않은 적은 더 가까이 다가와 웨이브가 늘어지지 않게 합니다.
        const bold = e.idle > 9, s = d > (bold ? 3.5 : 9.5) ? 1 : d < (bold ? 2.5 : 6.5) ? -1 : 0, side = bold ? 0 : e.id % 2 ? 0.55 : -0.55
        go((dx / d) * s - (dz / d) * side, (dz / d) * s + (dx / d) * side, def.speed)
        if (e.cd <= 0 && d < 12) { this.act(e, 'spit', 0.6); this.sfx('warn') }
      } else if (e.kind === 'roller') {
        go(dx / d, dz / d, d > 5 ? def.speed : def.speed * 0.3)
        if (e.cd <= 0 && d < 10.5) {
          const len = 11
          this.act(e, 'aim', 0.85, { dx: dx / d, dz: dz / d, g: this.fx.ground(G.line, e.p.x + (dx / d) * len * 0.5, e.p.z + (dz / d) * len * 0.5, 0.85, 0.85, [2.6, 0.35, 0.2], { rz: len * 0.5, rot: want, hold: true }) })
          this.sfx('warn')
        }
      } else if (e.kind === 'bomber') {
        go(dx / d, dz / d, def.speed)
        if (near < 1.5) { this.act(e, 'fuse', 0.8, { g: this.fx.ground(G.warn, e.p.x, e.p.z, 3, 0.8, [2.6, 0.7, 0.15], { hold: true }) }); this.sfx('warn') }
      } else if (e.kind === 'brute') {
        go(dx / d, dz / d, near > 1.8 ? def.speed : 0)
        if (near < 2.6 && e.cd <= 0) { const x = e.p.x + (dx / d) * 2, z = e.p.z + (dz / d) * 2; this.act(e, 'slam', 0.95, { x, z, g: this.fx.ground(G.warn, x, z, 3.3, 0.95, [2.6, 0.35, 0.2], { hold: true }) }); this.sfx('warn') }
      } else this.bossThink(e, d, dx / d, dz / d, go)
      return
    }
    a.t += dt * slow
    if (a.k !== 'dash' && a.k !== 'bdash') go(0, 0, 0)
    switch (a.k) {
      case 'bite':
        turn(5)
        if (a.t >= a.len && !a.done) {
          a.done = true
          e.v.x += Math.sin(e.face) * 9; e.v.z += Math.cos(e.face) * 9
          this.fx.ground(G.cone, e.p.x, e.p.z, 2.1, 0.22, ELEM.void.mid, { rot: e.face, p: 0.75 })
          if (d - e.r < 1.75 && Math.abs(angDiff(want, e.face)) < 0.9) this.hitMe(e.dmg, e.p.x, e.p.z)
        }
        if (a.t >= a.len + 0.25) { e.act = null; e.cd = rand(0.8, 1.4) }
        break
      case 'spit':
        turn(7)
        if (a.t >= a.len) {
          const n = this.wave >= 7 ? 3 : 1
          for (let i = 0; i < n; i++) this.shot(e.p.x + Math.sin(e.face) * 0.8, e.p.z + Math.cos(e.face) * 0.8, e.face + (i - (n - 1) / 2) * 0.26, 8.6, { r: 0.34, life: 2.2, dmg: e.dmg, elem: 'void', foe: true, size: 0.3 })
          this.fx.flash(e.p.x + Math.sin(e.face), 1.1, e.p.z + Math.cos(e.face), ELEM.void.hot, 2)
          e.lean.x -= Math.sin(e.face) * 0.6; e.lean.z -= Math.cos(e.face) * 0.6
          e.act = null; e.cd = rand(1.7, 2.8)
        }
        break
      case 'aim':
        e.face = Math.atan2(a.dx, a.dz)
        if (a.t >= a.len) { a.g?.end(); this.act(e, 'dash', 0.62, { dx: a.dx, dz: a.dz }); this.sfx('dodge') }
        break
      case 'dash':
        e.v.x = a.dx * 18; e.v.z = a.dz * 18
        this.fx.smoke(e.p.x, 0.2, e.p.z, 1, 0.5, [0.35, 0.28, 0.28], 0.9)
        this.fx.sparks(e.p.x, 0.15, e.p.z, -a.dx, -a.dz, 2, ELEM.fire.hot, 7, 0.5)
        this.hitAll(e.dmg, e.p.x, e.p.z, e.r + 0.65)
        if (a.t >= a.len) { e.act = null; e.cd = rand(2, 3.2); e.stun = 0.5 }
        break
      case 'fuse':
        a.g?.set(e.p.x, e.p.z)
        e.rig.u.uFlashC.value.setRGB(2.5, 0.8, 0.2)
        e.flash = Math.max(e.flash, Math.sin(a.t * 30) > 0 ? 0.55 : 0)
        e.squash = -a.t * 0.9
        if (a.t >= a.len) {
          const { x, z } = e.p
          this.cancel(e)
          this.fx.explode(x, z, 3, 'fire')
          this.sfx('boom')
          this.shake(0.35)
          this.hitAll(e.dmg, x, z, 3.3)
          e.hp = 0
          this.die(e, 0, 0, 'fire', false)
          this.blast(x, z, 3, 300, 'fire', true)
        }
        break
      case 'slam':
        if (a.t >= a.len) { const { x, z } = a; this.cancel(e); this.foeSlam(x, z, 3.3, e.dmg, 'rock'); e.cd = rand(1.5, 2.3); e.stun = 0.35 }
        break
      // ── 보스 ──
      case 'bslam':
        if (a.t >= a.len) {
          const { x, z } = a
          this.cancel(e)
          this.foeSlam(x, z, 5, e.dmg, 'void')
          if (e.rage) for (let i = 0; i < 12; i++) this.shot(x, z, (i / 12) * 6.283, 7.5, { r: 0.4, life: 2.4, dmg: e.dmg * 0.5, elem: 'void', foe: true, size: 0.34 })
          e.cd = e.rage ? 0.7 : 1.2
          e.stun = 0.3
        }
        break
      case 'rain':
        if (a.t >= a.len) { e.act = null; e.cd = e.rage ? 0.8 : 1.4 }
        break
      case 'fan':
        turn(2)
        if (a.t > 0.55 + e.pat * 0.3 && e.pat < (e.rage ? 5 : 3)) {
          const n = e.rage ? 9 : 7, off = e.pat % 2 ? 0.09 : 0
          for (let i = 0; i < n; i++) this.shot(e.p.x + Math.sin(e.face) * 2, e.p.z + Math.cos(e.face) * 2, e.face + (i - (n - 1) / 2) * 0.19 + off, 9.5, { r: 0.4, life: 2.4, dmg: e.dmg * 0.5, elem: 'void', foe: true, size: 0.34 })
          this.fx.flash(e.p.x + Math.sin(e.face) * 2, 2.6, e.p.z + Math.cos(e.face) * 2, ELEM.void.hot, 4)
          this.sfx('zap')
          e.pat++
        }
        if (a.t >= a.len) { e.act = null; e.pat = 0; e.cd = 1 }
        break
      case 'baim':
        e.face = Math.atan2(a.dx, a.dz)
        if (a.t >= a.len) { a.g?.end(); this.act(e, 'bdash', 0.75, { dx: a.dx, dz: a.dz }); this.sfx('slam') }
        break
      case 'bdash':
        e.v.x = a.dx * 19; e.v.z = a.dz * 19
        this.fx.smoke(e.p.x, 0.3, e.p.z, 2, 1.6, [0.35, 0.28, 0.32], 2)
        this.hitAll(e.dmg, e.p.x, e.p.z, e.r + 0.7)
        for (const o of this.world.obstacles) if (o.on && Math.hypot(o.x - e.p.x, o.z - e.p.z) < e.r + o.r + 0.6) this.smash(o, 5000)
        if (a.t >= a.len) { const { x, z } = e.p; e.act = null; e.cd = 1.4; e.stun = 0.8; this.foeSlam(x + a.dx * 1.5, z + a.dz * 1.5, 3, e.dmg * 0.7, 'rock') }
        break
    }
  }

  private bossThink(e: Enemy, d: number, nx: number, nz: number, go: (x: number, z: number, s: number) => void) {
    const red: RGB = [2.6, 0.3, 0.4], k = e.rage ? 0.78 : 1
    go(nx, nz, d > 5 ? FOES.boss.speed * (e.rage ? 1.5 : 1) : 0)
    if (!e.rage && e.hp < e.max * 0.5) {
      e.rage = true
      e.rig.u.uGlow.value = 1.9
      this.fx.explode(e.p.x, e.p.z, 5, 'void')
      this.shake(0.8)
      this.sfx('boom')
      this.banner('거암왕이 화났다!', '더 빠르고 거세져요')
      for (let i = 0; i < 5; i++) this.spawn(i < 3 ? 'pebble' : 'bomber')
      e.cd = 1
      return
    }
    if (e.cd > 0) return
    e.pat = 0
    const r = Math.random()
    this.sfx('warn')
    if (d < 6.5 && r < 0.6) {
      const x = e.p.x + nx * 3.2, z = e.p.z + nz * 3.2
      this.act(e, 'bslam', 1.1 * k, { x, z, g: this.fx.ground(G.warn, x, z, 5, 1.1 * k, red, { hold: true }) })
    } else if (r < 0.42) {
      this.act(e, 'rain', 1.5)
      const me = this.me.p
      for (let i = 0; i < (e.rage ? 13 : 8); i++) {
        const near = i < 2, x = clamp(me.x + (near ? rand(-1, 1) : rand(-8, 8)), -18, 18), z = clamp(me.z + (near ? rand(-1, 1) : rand(-8, 8)), -18, 18), t = 1 + i * 0.12
        this.fx.ground(G.warn, x, z, 2.1, t, red)
        this.after(t - 0.28, () => { for (let j = 0; j < 6; j++) this.fx.p(x + j * 0.5, 13 + j * 1.5, z, -2, -44, 0, ELEM.void.hot, { life: 0.3, size: 0.9, kind: SPARK }) })
        this.after(t, () => { if (this.state === 'play' || this.state === 'over') this.foeSlam(x, z, 2.1, e.dmg * 0.6, 'void') })
      }
    } else if (r < 0.72) this.act(e, 'fan', e.rage ? 2.3 : 1.7)
    else {
      const len = 15
      this.act(e, 'baim', 1.05 * k, { dx: nx, dz: nz, g: this.fx.ground(G.line, e.p.x + (nx * len) / 2, e.p.z + (nz * len) / 2, 2.3, 1.05 * k, red, { rz: len / 2, rot: Math.atan2(nx, nz), hold: true }) })
    }
  }

  private mote(x: number, z: number, heal: boolean) {
    this.emit('m', x, z, heal)
    if (this.motes.length < 160) this.motes.push({ x, y: 0.8, z, vx: rand(-4, 4), vy: rand(4, 8), vz: rand(-4, 4), t: 0, heal })
  }

  // ── 매 프레임 ────────────────────────────────

  /** real: 실제 지난 시간(초) */
  update(real: number) {
    if (this.paused) return
    let dt = Math.min(real, 0.05)
    if (this.state === 'pick') dt *= 0.12
    if (this.slowmo > 0) { this.slowmo -= real; dt *= 0.3 }
    if (this.stop > 0) { this.stop -= real; dt *= 0.06 }
    if (this.mode === 'guest') { this.guest(Math.min(real, 0.05), real); return }

    for (const l of this.later) l.t -= dt
    const due = this.later.filter((l) => l.t <= 0)
    if (due.length) { this.later = this.later.filter((l) => l.t > 0); for (const l of due) l.f() }

    if (this.state === 'play') {
      this.time += dt
      this.sense()
      for (const p of this.players) if (p.hp > 0) this.as(p, () => this.control(dt))
      this.tether()
      this.help(dt)
      this.waves(dt)
    }
    this.quiet(() => { for (const p of this.players) this.as(p, () => this.animateMe(dt)) })
    for (const e of this.foes) if (!e.dead) this.as(this.near(e.p.x, e.p.z), () => this.updateFoe(e, dt))
    this.separate()
    this.foes = this.foes.filter((e) => !e.dead)
    this.updateShots(dt)
    this.quiet(() => this.updateMotes(dt))
    this.updateDrops(dt)
    for (const p of this.players) this.as(p, () => this.updateOrbs(dt))
    if (this.comboT > 0 && (this.comboT -= dt) <= 0) { this.combo = 0; this.hud.combo(0) }
    this.mates()
    if (this.mode === 'host') this.broadcast(real)
    this.scenery(dt, real)
  }

  private scenery(dt: number, real: number) {
    for (const n of this.nums) n.t += dt
    this.nums = this.nums.filter((n) => n.t < n.life)

    // 반딧불
    if (Math.random() < dt * 9) { const a = rand(6.283), r = rand(4, 20); this.raw.p(Math.cos(a) * r, rand(0.3, 2.5), Math.sin(a) * r, rand(-0.4, 0.4), rand(0.1, 0.5), rand(-0.4, 0.4), [1.2, 1.5, 0.7], { life: rand(2, 4), size: 0.16 }) }
    this.raw.update(dt)
    this.camera(real, dt)
    this.world.update(dt, this.local.p, this.focus)
  }

  private mates() {
    const m = this.players.find((p) => p !== this.local)
    if (m) this.hud.mate({ name: m.hero.name, hp: Math.max(0, m.hp / m.max), ult: m.ult })
  }

  /** 한 화면에 둘이 있으므로 너무 멀어지지 않게 묶습니다. */
  private tether() {
    if (this.mode !== 'duo') return
    const [a, b] = this.players, dx = b.p.x - a.p.x, dz = b.p.z - a.p.z, d = Math.hypot(dx, dz), over = (d - 17) / 2
    if (over <= 0) return
    a.p.x += (dx / d) * over; a.p.z += (dz / d) * over
    b.p.x -= (dx / d) * over; b.p.z -= (dz / d) * over
  }

  // ── 조작 읽기 ─────────────────────────────────

  private sense() {
    this.as(this.local, () => this.readLocal())
    const q = this.players.find((p) => p !== this.local)
    if (!q) return
    if (this.mode === 'host') { q.ctl = this.remoteIn; return }
    const s = this.second?.()
    if (!s) return
    let want: number | null = null
    if (s.aim) want = Math.atan2(s.aim.x, s.aim.y)
    else if (s.fire) { const t = this.nearest(q.p.x, q.p.z, q.hero.range + 8); if (t) want = this.as2(q, () => this.lead(t)) }
    q.ctl = { mx: s.mx, my: s.my, fire: s.fire, want: want ?? (Math.hypot(s.mx, s.my) > 0.1 ? Math.atan2(s.mx, s.my) : null) }
    if (s.dodge) this.as(q, () => this.dodge())
    if (s.ult) this.as(q, () => this.ult())
  }
  private as2<T>(p: Player, f: () => T): T { const o = this.me; this.me = p; try { return f() } finally { this.me = o } }

  /** 조준: 마우스 → 스틱 → 가장 가까운 적 → 이동 방향 */
  private readLocal() {
    const me = this.me, i = this.input
    i.poll()
    let want: number | null = null
    if (i.mouse) {
      const r = new THREE.Raycaster()
      r.setFromCamera(new THREE.Vector2(i.mouse.x, i.mouse.y), this.cam)
      const o = r.ray.origin, d = r.ray.direction, t = (0.9 - o.y) / d.y
      if (d.y < 0) want = Math.atan2(o.x + d.x * t - me.p.x, o.z + d.z * t - me.p.z)
    } else if (i.aim) want = Math.atan2(i.aim.x, i.aim.y)
    else if (i.fire) { const t = this.nearest(me.p.x, me.p.z, me.hero.range + 8); if (t) want = this.lead(t) }
    if (want === null && Math.hypot(i.mx, i.my) > 0.1) want = Math.atan2(i.mx, i.my)
    me.ctl = { mx: i.mx, my: i.my, want, fire: i.fire }
  }

  private waves(dt: number) {
    const live = this.foes.length
    this.hud.wave(this.wave, this.queue.length + live, this.endless)
    this.leftN = this.queue.length + live
    const cap = Math.min(20, 8 + this.wave) + (this.players.length > 1 ? 4 : 0)
    if (this.queue.length) {
      this.spawnT -= dt
      if (this.spawnT <= 0 && live < cap) {
        for (let i = Math.min(this.queue.length, cap - live, 3 + Math.floor(this.wave / 3)); i--;) this.spawn(this.queue.shift()!)
        this.spawnT = live < 4 ? 1 : 2
      }
    } else if (!live && this.alive().length) {
      if (this.clearT < 0) { this.clearT = this.wave % LAST_WAVE === 0 ? 2.6 : 1.3; this.pulse(0.8) }
      this.clearT -= dt
      if (this.clearT <= 0) {
        this.clearT = -1
        if (this.wave === LAST_WAVE) { this.state = 'over'; this.input.release(); this.sfx('win'); this.mood(0); this.finish(true) } else this.offer()
      }
    }
  }

  private gauges() {
    const me = this.local
    this.hud.dodge(clamp(1 - (me.dodgeCd * me.mods.dodge) / 1.7, 0, 1))
    this.hud.ult(me.ult, me.ult >= 1)
  }

  private control(dt: number) {
    const me = this.me, i = me.ctl, want = i.want
    me.cd -= dt
    me.safe -= dt
    me.dodgeCd -= dt
    if (me === this.local) this.gauges()
    if (want !== null && !me.leap) me.face += angDiff(want, me.face) * damp(i.fire ? 34 : 17, dt)

    if (me.leap) {
      const l = me.leap
      l.t += dt / 0.58
      const t = Math.min(1, l.t)
      me.p.set(lerp(l.from.x, l.to.x, t), Math.sin(Math.PI * t ** 1.25) * 5.2, lerp(l.from.z, l.to.z, t))
      this.fx.fire(me.p.x, me.p.y + 0.6, me.p.z, 2, 0.4, ELEM.fire.mid, 1.1, 0.5)
      if (t >= 1) this.slam()
      return
    }
    const free = me.roll <= 0
    this.move(dt)
    if (free && i.fire && me.cd <= 0) {
      // 몸이 도는 중이어도 조준한 쪽으로 정확히 나가야 이동하며 뒤로 쏠 수 있습니다.
      if (want !== null) me.face = want
      this.attack()
      if (me === this.local) this.input.flick = null
    }
    if (me.storm > 0) {
      me.storm -= dt
      if (2.4 - me.storm > me.stormN * 0.17) {
        me.stormN++
        const list = this.foes.filter((e) => !e.dead && e.rise <= 0.6 && Math.hypot(e.p.x - me.p.x, e.p.z - me.p.z) < 12), t = list[Math.floor(rand(list.length))]
        const a = rand(6.283), r = rand(2, 6)
        this.strike(t ? t.p.x : me.p.x + Math.cos(a) * r, t ? t.p.z : me.p.z + Math.sin(a) * r)
      }
      if (me.storm <= 0) me.ultOn = false
    }
  }

  /** 걷기와 구르기. 손님 기기도 제 영웅은 이 함수로 먼저 움직여 봅니다. */
  private move(dt: number) {
    const me = this.me, i = me.ctl, m = this.mods
    if (me.roll > 0) {
      me.roll -= dt
      me.v.x = me.rollDir.x * 19
      me.v.z = me.rollDir.z * 19
      const c = ELEM[me.hero.elem].mid
      this.fx.p(me.p.x, 0.9, me.p.z, 0, 0, 0, [c[0] * 0.4, c[1] * 0.4, c[2] * 0.4], { life: 0.32, size: 1.5, grow: -0.8 })
      this.fx.sparks(me.p.x, 0.2, me.p.z, -me.rollDir.x, -me.rollDir.z, 2, c, 6, 0.5)
      if (me.roll <= 0) { me.v.x *= 0.35; me.v.z *= 0.35; me.squash = 0.7 }
    } else {
      const sp = me.hero.speed * m.speed * (i.fire ? 0.82 : 1), k = damp(13, dt)
      me.v.x += (i.mx * sp - me.v.x) * k
      me.v.z += (i.my * sp - me.v.z) * k
    }
    me.p.x += me.v.x * dt
    me.p.z += me.v.z * dt
    this.world.collide(me.p, 0.55)
  }

  private animateMe(dt: number) {
    const me = this.me, r = me.rig, sp = Math.hypot(me.v.x, me.v.z)
    me.ring?.set(me.p.x, me.p.z)
    me.armCd -= dt
    me.wakeCd -= dt
    this.poseArm(me)
    r.root.rotation.order = 'YXZ'
    r.root.rotation.x = 0
    if (me.hp <= 0) {
      // 쓰러진 모습
      if (this.players.length < 2 || this.state === 'over') return
      r.root.visible = true
      r.root.position.set(me.p.x, 0.45, me.p.z)
      r.root.rotation.x = -1.35
      r.u.uGlow.value = 0.25
      r.u.uFlash.value = 0
      return
    }
    if (this.state === 'menu') { this.menuT += dt; me.v.x = me.v.z = 0; me.face = Math.sin(this.menuT * 0.7) * 0.35 + 0.1 }
    me.walk += dt * (4 + sp * 1.75)
    me.recoil = Math.max(0, me.recoil - dt * 6)
    me.swing = Math.max(0, me.swing - dt * 4.5)
    me.squash *= Math.exp(-9 * dt)
    r.u.uFlash.value = Math.max(0, r.u.uFlash.value - dt * 7)
    r.u.uGlow.value = 1 + me.ult * 0.5 + (me.ult >= 1 ? Math.sin(this.fx.time * 9) * 0.4 : 0)
    r.root.position.copy(me.p)
    r.root.rotation.y = me.face
    r.root.visible = !(me.safe > 0 && me.roll <= 0 && !me.leap && me.rig.u.uFlash.value > 0.02 && Math.sin(this.fx.time * 55) > 0.4)
    const run = clamp(sp / 5, 0, 1), s = Math.sin(me.walk), b = r.body
    const cs = Math.cos(-me.face), sn = Math.sin(-me.face), lx = me.v.x * cs + me.v.z * sn, lz = -me.v.x * sn + me.v.z * cs
    b.position.y = Math.abs(s) * 0.13 * run + Math.sin(this.fx.time * 2.4) * 0.03
    b.rotation.x = lz * 0.022 - me.recoil * 0.2 + (me.leap ? me.leap.t * 0.9 - 0.3 : 0)
    b.rotation.z = -lx * 0.022
    b.rotation.y = s * 0.09 * run
    if (me.roll > 0) b.rotation.x = (1 - me.roll / 0.3) * Math.PI * 2
    b.position.y += me.roll > 0 ? Math.sin((1 - me.roll / 0.3) * Math.PI) * 0.7 : 0
    const q = me.squash * 0.28 * Math.cos(me.squash * 9)
    b.scale.set(1 + q, 1 - q, 1 + q)
    if (r.legL && r.legR) {
      // 상체는 조준 방향, 다리는 이동 방향. 뒤로 갈 때는 뒷걸음질합니다.
      const back = lz < -0.1 ? -1 : 1, hip = run > 0.1 ? clamp(Math.atan2(lx * back, lz * back), -1.3, 1.3) : 0
      for (const [leg, k] of [[r.legL, 1], [r.legR, -1]] as const) {
        leg.rotation.order = 'YXZ'
        leg.rotation.y += (hip - leg.rotation.y) * damp(16, dt)
        leg.rotation.x = s * 0.9 * run * k * back
      }
    }
    const up = me.leap || me.storm > 0 ? -2.6 : 0
    const wave = this.state === 'menu' ? Math.max(0, Math.sin(this.menuT * 1.1)) : 0
    if (r.armR) { r.armR.rotation.x = up || -s * 0.6 * run - Math.sin(me.swing * Math.PI) * 1.9; r.armR.rotation.z = 0 }
    if (r.armL) { r.armL.rotation.x = up || s * 0.6 * run - (me.hero.id === 'gudeul' || me.hero.id === 'dudung' ? Math.sin(me.swing * Math.PI) * 1.9 : 0); r.armL.rotation.z = -wave * (2 + Math.sin(this.menuT * 11) * 0.35) }
    // 항상 새어 나오는 원소 기운
    if (Math.random() < dt * (me.hero.id === 'gudeul' ? 16 : 11)) {
      const f = me.face
      if (me.hero.id === 'gudeul') { const ox = 0.24 * Math.cos(f) - 0.22 * Math.sin(f), oz = -0.24 * Math.sin(f) - 0.22 * Math.cos(f); this.fx.p(me.p.x + ox, me.p.y + 2.3, me.p.z + oz, rand(-0.2, 0.2), rand(1, 2), rand(-0.2, 0.2), [0.3, 0.26, 0.27], { life: 1, size: 0.25, grow: 0.7, kind: SMOKE, add: 0.1 }) }
      else if (me.hero.id === 'buru') this.fx.p(me.p.x + rand(-0.8, 0.8), me.p.y + rand(0.4, 2.2), me.p.z + rand(-0.8, 0.8), 0, -0.6, 0, [0.9, 1.7, 2.2], { life: 1, size: 0.17 })
      else if (me.hero.id === 'saerok') this.fx.p(me.p.x + rand(-0.7, 0.7), me.p.y + rand(1, 2.4), me.p.z + rand(-0.7, 0.7), rand(-0.4, 0.4), 0.5, rand(-0.4, 0.4), Math.random() < 0.5 ? [2, 0.8, 1.2] : [1.4, 1.9, 0.5], { life: 1.2, size: 0.15 })
      else if (me.hero.id === 'narae') { const q = rand(6.283); this.fx.p(me.p.x + Math.cos(q) * 0.9, me.p.y + rand(0.2, 1.8), me.p.z + Math.sin(q) * 0.9, -Math.sin(q) * 3, 0.6, Math.cos(q) * 3, [0.5, 1.5, 1.1], { life: 0.4, size: 0.2, kind: SPARK }) }
      else if (me.hero.id === 'dudung') { if (Math.random() < 0.15) this.fx.p(me.p.x, me.p.y + 2.3, me.p.z, rand(-0.4, 0.4), 1, rand(-0.4, 0.4), [2.2, 0.9, 0.8], { life: 0.9, size: 0.22 }) }
      else if (Math.random() < 0.35) { const x = me.p.x + 0.56 * Math.sin(f), z = me.p.z + 0.56 * Math.cos(f); this.fx.bolt(x, me.p.y + 1.5, z, x + rand(-0.7, 0.7), me.p.y + rand(0.9, 2.2), z + rand(-0.7, 0.7), ELEM.bolt.mid, 0.06, 0.1) }
    }
  }

  /** 땅에서 솟아오르는 모습 */
  private riseFoe(e: Enemy, dt: number) {
    const r = e.rig, me = this.near(e.p.x, e.p.z)
    e.rise -= dt
    const t = clamp(1 - e.rise / 0.6, 0, 1), k = 1 - (1 - t) ** 3
    r.root.visible = e.rise < 0.6
    r.root.position.set(e.p.x, -e.rig.h * (1 - k), e.p.z)
    r.root.scale.setScalar(e.scale)
    e.face = r.root.rotation.y = Math.atan2(me.p.x - e.p.x, me.p.z - e.p.z)
    if (e.rise < 0.6 && Math.random() < dt * 30) this.fx.smoke(e.p.x, 0.1, e.p.z, 1, e.r, [0.3, 0.22, 0.32], 1)
    if (e.kind === 'boss') this.shake(dt * 1.2)
  }

  private updateFoe(e: Enemy, dt: number) {
    const r = e.rig
    if (e.rise > 0) { this.quiet(() => this.riseFoe(e, dt)); return }
    // 맞은 적만 잠깐 멈추는 개별 역경직
    if (e.lastHit > 0) { e.lastHit -= dt; dt *= 0.1 }
    if (e.burn > 0) {
      e.burn -= dt
      e.burnTick -= dt
      if (Math.random() < dt * 13) this.fx.fire(e.p.x, rand(0.2, r.h * 0.7), e.p.z, 1, e.r * 0.8, ELEM.fire.mid, 0.6, 2)
      if (e.burnTick <= 0) { e.burnTick = 0.5; this.hurt(e, e.burnDps * 0.5, { elem: 'fire', quiet: true }); if (e.dead) return }
      if (e.burn <= 0) e.burnDps = 0
    }
    if (e.shock > 0) { e.shock -= dt; if (Math.random() < dt * 5) this.fx.bolt(e.p.x + rand(-0.6, 0.6), rand(0.2, r.h), e.p.z + rand(-0.6, 0.6), e.p.x + rand(-0.6, 0.6), rand(0.2, r.h), e.p.z + rand(-0.6, 0.6), ELEM.bolt.mid, 0.07, 0.1) }
    if (e.frozen > 0) {
      e.frozen -= dt
      const k = Math.exp(-8 * dt)
      e.v.x *= k; e.v.z *= k
      if (e.frozen <= 0) this.fx.debris(e.p.x, r.h * 0.5, e.p.z, 6, [0xc8efff, 0x8fd0f5], 0, 0, 5, 0.17, 0.4)
    } else {
      e.chill = Math.max(0, e.chill - dt * 0.16)
      if (e.stun > 0) { e.stun -= dt; const k = Math.exp(-6 * dt); e.v.x *= k; e.v.z *= k } else this.brain(e, dt)
      if (e.dead) return
    }
    e.p.x += e.v.x * dt
    e.p.z += e.v.z * dt
    const hit = this.world.collide(e.p, e.r)
    if (hit && e.act?.k === 'dash') { this.smash(hit, 600); e.act = null; e.cd = 2.6; e.stun = 1; this.shake(0.15); this.sfx('slam'); this.fx.smoke(e.p.x, 0.6, e.p.z, 5, 1, [0.35, 0.3, 0.3]) }

    this.quiet(() => this.poseFoe(e, dt))
  }

  private poseFoe(e: Enemy, dt: number) {
    const r = e.rig
    e.flash = Math.max(0, e.flash - dt * 9)
    e.squash *= Math.exp(-10 * dt)
    e.lean.x *= Math.exp(-9 * dt)
    e.lean.z *= Math.exp(-9 * dt)
    e.barT -= dt
    e.idle += dt
    r.u.uFlash.value = e.flash
    r.u.uIce.value += ((e.frozen > 0 ? 1 : Math.min(0.5, e.chill * 0.6)) - r.u.uIce.value) * damp(18, dt)
    const sp = Math.hypot(e.v.x, e.v.z), still = e.frozen > 0, a = e.act, b = r.body
    if (!still) e.walk += dt * (2.5 + sp * 2)
    const s = Math.sin(e.walk), run = still ? 0 : clamp(sp / 2.5, 0, 1)
    r.root.position.set(e.p.x + (still ? rand(-0.015, 0.015) : 0), 0, e.p.z)
    r.root.rotation.y = e.face
    const cs = Math.cos(-e.face), sn = Math.sin(-e.face)
    b.rotation.x = clamp(-e.lean.x * sn + e.lean.z * cs, -0.7, 0.7)
    b.rotation.z = clamp(-(e.lean.x * cs + e.lean.z * sn), -0.7, 0.7) + s * 0.07 * run
    b.position.y = Math.abs(s) * 0.12 * run + (e.kind === 'spitter' && !still ? Math.sin(e.walk * 0.8) * 0.15 : 0)
    const q = e.squash * 0.3 * Math.cos(e.squash * 8)
    b.scale.set(1 + q, 1 - q, 1 + q)
    if (r.legL && r.legR) { r.legL.rotation.x = s * 0.8 * run; r.legR.rotation.x = -s * 0.8 * run }
    let arm = -s * 0.5 * run
    if (a?.k === 'bite') { arm = a.done ? 0.3 : lerp(0, -2.3, a.t / a.len); b.rotation.x += a.done ? 0.45 : -0.3 * (a.t / a.len) }
    if (a?.k === 'slam' || a?.k === 'bslam') { const t = clamp(a.t / a.len, 0, 1); arm = t > 0.88 ? lerp(-2.8, 0.2, (t - 0.88) / 0.12) : lerp(0, -2.8, Math.min(1, t * 1.7)); b.rotation.x += t > 0.88 ? 0.35 : -0.25 * t }
    if (a?.k === 'rain' || a?.k === 'fan') arm = -2.5 + Math.sin(a.t * 20) * 0.1
    if (r.armR) r.armR.rotation.x = arm
    if (r.armL) r.armL.rotation.x = a ? arm : -arm
    if (r.spin) {
      if (e.kind === 'roller') { r.spin.rotation.x += (a?.k === 'aim' ? 26 : sp * 1.5) * dt * (still ? 0 : 1); if (a?.k === 'aim') { b.position.x = rand(-0.05, 0.05); if (Math.random() < 0.5) this.fx.sparks(e.p.x, 0.1, e.p.z, -a.dx, -a.dz, 1, ELEM.fire.hot, 7, 0.4) } else b.position.x = 0 }
      else if (!still) r.spin.rotation.y += dt * (a ? 11 : 2)
    }
    r.root.scale.setScalar(e.scale)
  }

  /** 적끼리, 적과 주인공이 겹치지 않게 밀어냅니다. */
  private separate() {
    const f = this.foes
    for (let i = 0; i < f.length; i++) {
      const a = f[i]
      if (a.dead || a.rise > 0) continue
      for (let j = i + 1; j < f.length; j++) {
        const b = f[j]
        if (b.dead || b.rise > 0) continue
        const dx = b.p.x - a.p.x, dz = b.p.z - a.p.z, d = Math.hypot(dx, dz) || 0.01, o = a.r + b.r - d
        if (o <= 0) continue
        const ma = FOES[a.kind].mass, mb = FOES[b.kind].mass, k = (o * 0.5) / (d * (ma + mb))
        a.p.x -= dx * k * mb; a.p.z -= dz * k * mb
        b.p.x += dx * k * ma; b.p.z += dz * k * ma
      }
      for (const me of this.players) {
      if (me.leap || me.roll > 0 || me.hp <= 0) continue
      const dx = me.p.x - a.p.x, dz = me.p.z - a.p.z, d = Math.hypot(dx, dz) || 0.01, o = a.r + 0.45 - d
      if (o > 0) { const k = (o * 0.4) / d; me.p.x += dx * k; me.p.z += dz * k }
      }
    }
  }

  private updateShots(dt: number) {
    for (const s of this.shots) this.as(s.owner ?? this.local, () => this.flyShot(s, dt))
    this.shots = this.shots.filter((s) => { if (s.life > 0 && Math.hypot(s.x, s.z) < ARENA + 6) return true; if (s.burst && this.mode !== 'guest') this.as(s.owner ?? this.local, () => this.pop(s)); this.scene.remove(s.mesh); this.emit('x', s.id); return false })
  }

  private flyShot(s: Shot, dt: number) {
    s.life -= dt
    if (s.back) {
      s.mesh.rotation.y += dt * 22
      if (s.life < s.full / 2) {
        // 돌아오는 길: 던진 영웅을 따라가고, 적을 한 번 더 때립니다.
        if (!s.turned) { s.turned = true; s.hit.clear(); s.life = s.full / 2 }
        const o = (s.owner ?? this.local).p, dx = o.x - s.x, dz = o.z - s.z, d = Math.hypot(dx, dz) || 1, k = damp(10, dt)
        s.vx += ((dx / d) * 24 - s.vx) * k
        s.vz += ((dz / d) * 24 - s.vz) * k
        s.life = d < 0.9 ? 0 : Math.max(s.life, 0.05)
      }
    }
    s.x += s.vx * dt
    s.z += s.vz * dt
    s.mesh.position.set(s.x, s.y, s.z)
    s.puff -= dt
    const c = ELEM[s.elem]
    if (s.puff <= 0) {
      s.puff = 0.022
      if (s.elem === 'ice') this.fx.p(s.x, s.y, s.z, rand(-0.5, 0.5), rand(-0.3, 0.3), rand(-0.5, 0.5), c.mid, { life: 0.3, size: s.heavy ? 0.9 : 0.55, grow: -0.4 })
      else if (s.foe) this.fx.p(s.x, s.y, s.z, rand(-0.5, 0.5), rand(-0.2, 0.6), rand(-0.5, 0.5), c.mid, { life: 0.35, size: 1, grow: -0.7, kind: Math.random() < 0.5 ? FIRE : GLOW })
      else if (s.elem === 'wind' || s.elem === 'leaf') this.fx.p(s.x, s.y, s.z, rand(-1, 1), rand(-0.3, 0.6), rand(-1, 1), c.mid, { life: 0.28, size: s.elem === 'wind' ? 0.95 : 0.7, grow: -0.5 })
      else this.fx.p(s.x, s.y, s.z, s.vx * 0.15, rand(0, 1), s.vz * 0.15, c.mid, { life: 0.22, size: 0.55, grow: 0.25, kind: FIRE, add: 0.6 })
    }
    if (this.mode === 'guest') return
    for (const o of this.world.obstacles) {
      if (!o.on || Math.hypot(o.x - s.x, o.z - s.z) > o.r + s.r * 0.6) continue
      // 바람개비는 돌 위로 넘어갑니다.
      if (!s.foe && (!s.back || o.kind === 'crystal')) this.smash(o, s.dmg)
      if (o.kind !== 'crystal' && !s.back) { s.life = 0; this.fx.sparks(s.x, s.y, s.z, -s.vx * 0.03, -s.vz * 0.03, 5, c.hot, 7); this.fx.debris(s.x, s.y, s.z, 1, [0xa79a9c], -s.vx * 0.03, -s.vz * 0.03, 4, 0.14) }
    }
    if (s.life <= 0) return
    if (s.foe) {
      for (const p of this.players) {
        if (s.life <= 0 || p.hp <= 0 || Math.hypot(p.p.x - s.x, p.p.z - s.z) >= s.r + 0.45 || p.roll > 0 || p.leap) continue
        this.as(p, () => this.hitMe(s.dmg, s.x - s.vx, s.z - s.vz))
        this.fx.impact(s.x, s.y, s.z, 0, 0, 'void', false)
        s.life = 0
      }
      return
    }
    const v = Math.hypot(s.vx, s.vz)
    for (const e of this.foes) {
      if (e.dead || e.rise > 0.6 || s.hit.has(e.id) || Math.hypot(e.p.x - s.x, e.p.z - s.z) > e.r + s.r) continue
      s.hit.add(e.id)
      if (s.burst) { s.life = 0; break }
      this.hurt(e, s.dmg, { dx: s.vx / v, dz: s.vz / v, kb: s.elem === 'fire' ? 2.6 : 6, elem: s.elem, heavy: s.heavy })
      if (s.pierce-- <= 0) { s.life = 0; break }
    }
  }

  private updateMotes(dt: number) {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color()
    this.motes = this.motes.filter((m) => {
      m.t += dt
      const me = this.near(m.x, m.z), real = this.mode !== 'guest'
      const dx = me.p.x - m.x, dz = me.p.z - m.z, d = Math.hypot(dx, dz)
      if (m.t > 0.45 && me.hp > 0 && (d < 5 || !this.foes.length || m.t > 6)) {
        const k = damp(9, dt), s = 11 + m.t * 7
        m.vx += ((dx / (d || 1)) * s - m.vx) * k
        m.vz += ((dz / (d || 1)) * s - m.vz) * k
        m.vy += ((1 - m.y) * 6 - m.vy) * k
      } else { m.vy -= 20 * dt; m.vx *= Math.exp(-2 * dt); m.vz *= Math.exp(-2 * dt) }
      m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt
      if (m.y < 0.28) { m.y = 0.28; m.vy = Math.abs(m.vy) * 0.4 }
      if (d < 0.9 && m.t > 0.35) {
        this.sfx('pick')
        this.fx.p(m.x, m.y, m.z, 0, 1, 0, m.heal ? [0.8, 3, 1] : [1, 2.5, 2.6], { life: 0.2, size: 1.1 })
        if (m.heal) { if (real) this.as(me, () => this.heal(me.max * 0.16)); this.num(me.p.x, 2.5, me.p.z, '회복', '#86f09a', 23) } else if (real) { this.score += 2; for (const p of this.players) if (p.hp > 0) this.as(p, () => this.charge(0.006 * this.mods.ult)) }
        return false
      }
      return true
    })
    this.moteMesh.count = this.motes.length
    this.motes.forEach((m, i) => {
      this.moteMesh.setMatrixAt(i, m4.compose(new THREE.Vector3(m.x, m.y, m.z), q.setFromEuler(e.set(0, m.t * 5, 0)), m.heal ? one.clone().multiplyScalar(1.8) : one))
      this.moteMesh.setColorAt(i, m.heal ? c.setRGB(0.5, 2.8, 0.8) : c.setRGB(0.5, 2.1, 2.3))
    })
    this.moteMesh.instanceMatrix.needsUpdate = true
    if (this.moteMesh.instanceColor) this.moteMesh.instanceColor.needsUpdate = true
  }

  private updateOrbs(dt: number) {
    const me = this.me, n = me.orbs.length
    if (me === this.local) this.orbA += dt * 3.2
    for (const [k, v] of me.orbCd) if (v <= dt) me.orbCd.delete(k); else me.orbCd.set(k, v - dt)
    me.orbs.forEach((o, i) => {
      const a = this.orbA + (i / n) * 6.283
      o.visible = me.hp > 0
      o.position.set(me.p.x + Math.cos(a) * 2.5, 1 + Math.sin(a * 2) * 0.15, me.p.z + Math.sin(a) * 2.5)
      if (this.state !== 'play' || me.hp <= 0) return
      if (Math.random() < dt * 40) this.fx.p(o.position.x, o.position.y, o.position.z, 0, 0, 0, ELEM.ice.mid, { life: 0.28, size: 0.75, grow: -0.5 })
      if (this.mode === 'guest') return
      for (const e of this.foes) {
        if (e.dead || me.orbCd.has(e.id) || Math.hypot(e.p.x - o.position.x, e.p.z - o.position.z) > e.r + 0.4) continue
        me.orbCd.set(e.id, 0.5)
        const dx = e.p.x - me.p.x, dz = e.p.z - me.p.z, d = Math.hypot(dx, dz) || 1
        this.hurt(e, 130, { dx: dx / d, dz: dz / d, kb: 6, elem: me.hero.elem })
      }
    })
  }

  private camera(real: number, dt: number) {
    const me = this.local, tall = clamp(1.35 / this.cam.aspect, 1, 1.75)
    this.trauma = Math.max(0, this.trauma - real * 1.9)
    this.kick.multiplyScalar(Math.exp(-11 * real))
    this.zoom = Math.max(0, this.zoom - real * 1.6)
    const s = this.trauma ** 2, t = this.fx.time * 1 + performance.now() / 1000
    const n = (k: number) => Math.sin(t * 41 * k + k * 9) * 0.6 + Math.sin(t * 67 * k) * 0.4
    if (this.state === 'menu') {
      // 넓은 화면은 영웅을 왼쪽에, 좁은 화면은 위쪽에 둡니다.
      const wide = this.cam.aspect > 1, a = Math.sin(this.menuT * 0.25) * 0.14
      const look = new THREE.Vector3(wide ? 1.75 : 0, wide ? 1.35 : -1.5, 0)
      this.cam.position.set(look.x + Math.sin(a) * 7.4, wide ? 2.3 : 1.9, Math.cos(a) * (wide ? 7.6 : 12.5))
      this.cam.lookAt(look)
      this.cam.fov = 40
      this.cam.updateProjectionMatrix()
      this.focus.set(0, 0, 0)
      return
    }
    const two = this.mode === 'duo', q = this.players[1] ?? me
    // 쓰러지면 친구를 비춥니다.
    const see = me.hp <= 0 && !two ? this.near(me.p.x, me.p.z) : me
    const cx = two ? (me.p.x + q.p.x) / 2 : see.p.x, cz = two ? (me.p.z + q.p.z) / 2 : see.p.z, gap = two ? Math.hypot(me.p.x - q.p.x, me.p.z - q.p.z) : 0
    this.spread += (1 + clamp(gap - 6, 0, 12) * 0.055 - this.spread) * damp(4, real)
    const ax = two ? 0 : Math.sin(see.face), az = two ? 0 : Math.cos(see.face)
    this.focus.x += (cx + ax * 1.7 - this.focus.x) * damp(6, dt + real * 0.2)
    this.focus.z += (cz + az * 1.3 - this.focus.z) * damp(6, dt + real * 0.2)
    const big = this.foes.some((e) => e.kind === 'boss') ? 1.14 : 1, h = 14.6 * tall * big * this.spread, b = 13.2 * tall * big * this.spread
    this.cam.position.set(this.focus.x + n(1) * s * 0.9 + this.kick.x, h + n(1.3) * s * 0.6, this.focus.z + b + n(0.8) * s * 0.9 + this.kick.z)
    this.cam.lookAt(this.focus.x + this.kick.x * 0.6, 0.4, this.focus.z + this.kick.z * 0.6)
    this.cam.rotateZ(n(0.7) * s * 0.03)
    this.cam.fov = 38 - Math.sin(this.zoom * Math.PI) * 4 - this.post.punch * 1.5
    this.cam.updateProjectionMatrix()
  }

  // ── 각자 기기로 함께하기 ───────────────────────
  // 방장 기기가 전투를 계산합니다. 손님은 조작을 보내고, 받은 상태와 이펙트를 그립니다.

  private broadcast(real: number) {
    const l = this.link
    if (!l) return
    if (this.out.length) { l.send(['e', this.out]); this.out = [] }
    if ((this.castT -= real) > 0) return
    this.castT = 1 / 32
    l.cast([this.seq++, STATES.indexOf(this.state), this.wave, this.leftN, this.combo, +this.endless, this.bossK,
      this.players.map((p) => [p.p.x, p.p.y, p.p.z, p.v.x, p.v.z, p.face, p.hp, p.max, p.ult, p.leap ? p.leap.t : -1, p.roll, p.storm, p.recoil, p.swing, p.squash, p.rig.u.uFlash.value, p.rev, p.orbs.length, p.mods.speed, p.mods.dodge]),
      this.foes.map((e) => [e.id, KINDS.indexOf(e.kind), e.p.x, e.p.z, e.v.x, e.v.z, e.face, e.hp / e.max, e.rise, Math.max(0, e.frozen), e.chill, e.flash, e.squash, e.lean.x, e.lean.z, Math.max(0, e.barT), e.scale, +e.rage,
        e.act ? [ACTS.indexOf(e.act.k), e.act.t, e.act.len, e.act.dx, e.act.dz, +!!e.act.done] : 0])])
  }

  /** 친구 기기에서 온 상태 (방장: 조작, 손님: 전투 상황) */
  onState(m: unknown[]) {
    if (this.mode === 'host') {
      const [n, mx, my, want, fire, d, u] = m as [number, number, number, number | null, number, number, number]
      if (n <= this.seen) return
      this.seen = n
      const l = Math.max(1, Math.hypot(mx, my)), q = this.players.find((p) => p !== this.local)
      this.remoteIn = { mx: mx / l, my: my / l, want, fire: !!fire }
      if (!q) return
      q.ctl = this.remoteIn
      if (d > this.got.d) { this.got.d = d; this.as(q, () => this.dodge()) }
      if (u > this.got.u) { this.got.u = u; this.as(q, () => this.ult()) }
      return
    }
    if (this.mode !== 'guest') return
    const [n, st, wave, left, combo, endless, boss, ps, fs] = m as [number, number, number, number, number, number, number | null, number[][], [...number[], number[] | 0][]]
    if (n <= this.seen) return
    this.seen = n
    this.state = STATES[st]
    this.wave = wave; this.leftN = left; this.endless = !!endless
    if (combo !== this.combo) { this.combo = combo; this.hud.combo(combo) }
    if (boss !== this.bossK) this.boss(boss)
    ps.forEach((a, i) => {
      const p = this.players[i]
      if (!p) return
      const own = p === this.local, fired = a[13] > 0.75 && p.swing < 0.6
      Object.assign(p.net, { x: a[0], y: a[1], z: a[2], vx: a[3], vz: a[4], leap: a[9] })
      if (!own) { p.face += angDiff(a[5], p.face) * 0.6; p.roll = a[10] }
      if (own && a[6] <= 0) p.roll = 0
      if (own && fired) this.input.flick = null
      p.hp = a[6]; p.max = a[7]; p.ult = a[8]; p.storm = a[11]; p.recoil = a[12]; p.swing = a[13]; p.squash = a[14]; p.rev = a[16]
      if (a[15] > p.rig.u.uFlash.value) { p.rig.u.uFlash.value = a[15]; p.rig.u.uFlashC.value.setRGB(2, 0.35, 0.3) }
      p.leap = a[9] >= 0 ? { t: a[9], from: { x: 0, z: 0 }, to: { x: 0, z: 0 } } : null
      p.mods.speed = a[18]; p.mods.dodge = a[19]
      this.fitOrbs(p, a[17])
    })
    const live = new Set<number>()
    for (const row of fs) {
      const a = row as number[], act = row[18] as number[] | 0
      live.add(a[0])
      let e = this.foes.find((x) => x.id === a[0])
      if (!e) {
        const kind = KINDS[a[1]], rig = makeRig(kind)
        rig.root.visible = false
        this.scene.add(rig.root)
        e = { id: a[0], kind, rig, p: new THREE.Vector3(a[2], 0, a[3]), v: { x: 0, z: 0 }, hp: 1, max: 1, r: FOES[kind].r, face: a[6], scale: a[16], rise: a[8], stun: 0, act: null, cd: 0, walk: rand(6), burn: 0, burnDps: 0, burnTick: 0, chill: 0, frozen: 0, shock: 0, flash: 0, squash: 0, lean: { x: 0, z: 0 }, dead: false, dmg: 0, pat: 0, rage: false, barT: 0, lastHit: 0, idle: 0, tx: a[2], tz: a[3] }
        this.foes.push(e)
      }
      e.tx = a[2]; e.tz = a[3]; e.v.x = a[4]; e.v.z = a[5]; e.face += angDiff(a[6], e.face) * 0.6; e.hp = a[7]; e.rise = a[8]; e.frozen = a[9]; e.chill = a[10]
      e.flash = a[11]; e.squash = a[12]; e.lean.x = a[13]; e.lean.z = a[14]; e.barT = a[15]
      e.rig.u.uFlashC.value.setRGB(1.15, 1.08, 1)
      if (a[17]) e.rig.u.uGlow.value = 1.9
      e.act = act ? { k: ACTS[act[0]], t: act[1], len: act[2], dx: act[3], dz: act[4], done: !!act[5], x: 0, z: 0 } : null
    }
    this.foes = this.foes.filter((e) => { if (live.has(e.id)) return true; this.dispose(e); return false })
  }

  /** 순서대로 온 사건들 */
  onMsg(m: unknown[]) {
    if (m[0] === 'picked') { this.remotePick?.(String(m[1])); return }
    if (m[0] !== 'e' || this.mode !== 'guest') return
    for (const v of m[1] as unknown[][]) {
      const a = v as [string, ...number[]]
      switch (v[0]) {
        case 'f': {
          const k = String(v[1])
          if (!TAPED.has(k) && k !== 'p') break
          const h: unknown = Reflect.apply(Reflect.get(this.raw, k) as (...x: unknown[]) => unknown, this.raw, v[2] as unknown[])
          if (v[3]) this.held.set(v[3] as number, h as GroundHandle)
          break
        }
        case 'gs': this.held.get(a[1])?.set(a[2], a[3]); break
        case 'ge': this.held.get(a[1])?.end(); this.held.delete(a[1]); break
        case 'a': this.snd.play(v[1] as Sfx); break
        case 'mood': this.snd.mood = a[1]; break
        case 'punch': this.punch(a[1]); break
        case 'sh': this.shake(a[1], a[2], a[3]); break
        case 'ban': this.hud.banner(String(v[1]), String(v[2])); break
        case 'n': this.num(a[1], a[2], a[3], String(v[4]), String(v[5]), a[6]); break
        case 'm': this.mote(a[1], a[2], !!v[3]); break
        case 's': this.shot(a[1], a[2], a[3], a[4], v[5] as ShotOpt, a[6]); break
        case 'w': this.drop(a[1], a[2], a[3], a[4], a[5]); break
        case 'up': { const p = this.players[a[1]]; if (p) { p.plus = a[2]; p.bits = a[3]; this.showArm(p) } break }
        case 'wx': {
          const d = this.drops.find((q) => q.id === a[1]), p = this.players[a[2]]
          if (!d) break
          if (p && STARS[a[3] - 1]) this.equip(p, d.w, a[3])
          this.unDrop(d)
          this.drops = this.drops.filter((q) => q !== d)
          break
        }
        case 'x': { const s = this.shots.find((q) => q.id === a[1]); if (s) s.life = 0; break }
        case 'ob': { const o = this.world.obstacles[a[1]]; if (o) o.on = o.mesh.visible = false; break }
        case 'regrow': this.world.regrow(); break
        case 'pulse': this.world.pulse(a[1]); break
        case 'hurt': this.post.hurt = 1; break
        case 'pick': {
          this.input.release()
          const list = (v[1] as string[]).flatMap((id) => UPGRADES.filter((u) => u.id === id))
          this.hud.choose(list, new Map(v[2] as [string, number][]), '룬을 하나 고르세요', (u) => { this.link?.send(['picked', u.id]); this.hud.wait(true) })
          break
        }
        case 'go': this.hud.wait(false); break
        case 'over': this.input.release(); for (const p of this.players) p.ring?.end(); this.hud.over(!!v[1], v[2] as Parameters<Hud['over']>[1]); break
      }
    }
  }

  private guest(dt: number, real: number) {
    const me = this.local
    if (this.state === 'play') {
      this.sense()
      me.dodgeCd -= dt
      if (me.hp > 0 && !me.leap) {
        if (me.ctl.want !== null) me.face += angDiff(me.ctl.want, me.face) * damp(me.ctl.fire ? 34 : 17, dt)
        this.quiet(() => this.move(dt))
      }
    } else me.ctl = { mx: 0, my: 0, want: null, fire: false }
    if ((this.castT -= real) <= 0) {
      this.castT = 1 / 40
      this.link?.cast([this.seq++, me.ctl.mx, me.ctl.my, me.ctl.want, +me.ctl.fire, this.press.d, this.press.u])
    }
    for (const p of this.players) {
      const n = p.net, own = p === me && p.hp > 0 && n.leap < 0 && this.state === 'play'
      n.x += n.vx * dt
      n.z += n.vz * dt
      const ex = n.x - p.p.x, ez = n.z - p.p.z
      // 내 영웅은 먼저 움직이고 방장 쪽 위치로 천천히 맞춥니다. 크게 어긋나면 바로 옮깁니다.
      const k = Math.hypot(ex, ez) > 3.5 ? 1 : damp(own ? 4 : 20, dt)
      p.p.x += ex * k
      p.p.z += ez * k
      p.p.y += (n.y - p.p.y) * (n.leap < 0 ? 1 : damp(30, dt))
      if (!own) { p.v.x = n.vx; p.v.z = n.vz }
      this.as(p, () => { this.animateMe(dt); this.updateOrbs(dt) })
    }
    for (const e of this.foes) {
      if (e.rise > 0) { this.riseFoe(e, dt); continue }
      e.tx += e.v.x * dt
      e.tz += e.v.z * dt
      const k = damp(20, dt)
      e.p.x += (e.tx - e.p.x) * k
      e.p.z += (e.tz - e.p.z) * k
      if (e.act) e.act.t += dt
      this.poseFoe(e, dt)
    }
    this.updateShots(dt)
    this.updateMotes(dt)
    this.updateDrops(dt)
    this.hp()
    this.gauges()
    this.hud.wave(this.wave, this.leftN, this.endless)
    this.mates()
    this.scenery(dt, real)
  }

  /** 피해 숫자와 체력바 */
  overlay() {
    const g = this.g2, c = g.canvas, pr = Math.min(devicePixelRatio, 2), w = innerWidth, h = innerHeight
    if (c.width !== Math.round(w * pr) || c.height !== Math.round(h * pr)) { c.width = Math.round(w * pr); c.height = Math.round(h * pr) }
    g.setTransform(pr, 0, 0, pr, 0, 0)
    g.clearRect(0, 0, w, h)
    if (this.state === 'menu') return
    this.cam.updateMatrixWorld()
    const v = new THREE.Vector3(), at = (x: number, y: number, z: number): [number, number] => { v.set(x, y, z).project(this.cam); return [(v.x * 0.5 + 0.5) * w, (0.5 - v.y * 0.5) * h] }
    const k = clamp(Math.min(w, h) / 620, 0.72, 1.25)
    for (const e of this.foes) {
      if (e.barT <= 0 || e.kind === 'boss' || e.dead) continue
      const [x, y] = at(e.p.x, e.rig.h * e.scale + 0.45, e.p.z), bw = (e.kind === 'brute' ? 78 : 42) * k, f = clamp(e.hp / e.max, 0, 1)
      g.fillStyle = 'rgba(20,10,26,.78)'
      g.fillRect(x - bw / 2 - 2, y - 5, bw + 4, 9)
      g.fillStyle = e.frozen > 0 ? '#8fe2ff' : '#ff6a55'
      g.fillRect(x - bw / 2, y - 3, bw * f, 5)
    }
    if (this.players.length > 1) for (const p of this.players) {
      const down = p.hp <= 0, [x, y] = at(p.p.x, down ? 1.5 : p.rig.h + 0.75 + p.p.y, p.p.z), bw = 58 * k
      g.textAlign = 'center'
      g.font = `${15 * k}px "Black Han Sans", sans-serif`
      g.lineWidth = 4
      g.strokeStyle = 'rgba(28,12,30,.92)'
      const name = down ? '도와줘!' : this.mode === 'duo' ? `${this.players.indexOf(p) + 1}P` : p === this.local ? '나' : '친구'
      g.strokeText(name, x, y - 9 * k)
      g.fillStyle = p.hero.color
      g.fillText(name, x, y - 9 * k)
      g.fillStyle = 'rgba(20,10,26,.78)'
      g.fillRect(x - bw / 2 - 2, y - 5, bw + 4, down ? 10 : 13)
      g.fillStyle = down ? '#86f09a' : p.hp / p.max < 0.3 ? '#ff5340' : '#64d66f'
      g.fillRect(x - bw / 2, y - 3, bw * (down ? p.rev : p.hp / p.max), 6)
      if (!down) { g.fillStyle = p.hero.color; g.fillRect(x - bw / 2, y + 4, bw * p.ult, 3) }
    }
    g.textAlign = 'center'
    g.lineJoin = 'round'
    // 떨어진 무기 이름표
    for (const d of this.drops) {
      if (d.t < 0.4) continue
      const [x, y] = at(d.x, 2.35, d.z), a = this.local.arm, near = Math.hypot(this.local.p.x - d.x, this.local.p.z - d.z) < 4.5
      g.font = `${16 * k}px "Black Han Sans", sans-serif`
      g.lineWidth = 4
      g.strokeStyle = 'rgba(28,12,30,.92)'
      g.fillStyle = STARS[d.lv - 1].css
      const name = `${d.w.name} ${'★'.repeat(d.lv)}`
      g.strokeText(name, x, y)
      g.fillText(name, x, y)
      if (!near || this.mode === 'duo') continue
      const tip = !a ? '줍기' : d.lv > a.lv ? '더 좋은 무기' : a.w === d.w ? (a.lv < 4 && d.lv >= a.lv - 1 ? '합치면 별 +1' : `강화 조각 +${BITS[d.lv]}`) : d.lv === a.lv ? '서 있으면 바꿔요' : `강화 조각 +${BITS[d.lv]}`
      g.font = `${13 * k}px "Black Han Sans", sans-serif`
      g.strokeText(tip, x, y + 16 * k)
      g.fillStyle = '#fff'
      g.fillText(tip, x, y + 16 * k)
      if (d.hold > 0) { g.fillStyle = 'rgba(20,10,26,.78)'; g.fillRect(x - 32, y + 21 * k, 64, 8); g.fillStyle = '#ffd84a'; g.fillRect(x - 30, y + 21 * k + 2, 60 * Math.min(1, d.hold / 0.8), 4) }
    }
    for (const n of this.nums) {
      const t = n.t / n.life, [x, y] = at(n.x + n.vx * n.t, n.y, n.z), pop = t < 0.14 ? lerp(1.9, 1, t / 0.14) : 1, s = n.size * k * pop
      g.globalAlpha = t > 0.65 ? 1 - (t - 0.65) / 0.35 : 1
      g.font = `${s}px "Black Han Sans", sans-serif`
      const yy = y - (1 - (1 - t) ** 2) * 46 * k
      g.lineWidth = s * 0.2
      g.strokeStyle = 'rgba(28,12,30,.92)'
      g.strokeText(n.text, x, yy)
      g.fillStyle = n.css
      g.fillText(n.text, x, yy)
    }
    g.globalAlpha = 1
  }
}
