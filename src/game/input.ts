import { clamp } from './util'

type Stick = { id: number; ox: number; oy: number; x: number; y: number }

/** 키보드+마우스와 터치 스틱을 같은 모양의 상태로 합칩니다. */
export class Input {
  /** 이동 (화면 기준, 길이 0~1) */
  mx = 0
  my = 0
  fire = false
  /** 마우스 위치 (-1~1). 터치면 null */
  mouse: { x: number; y: number } | null = null
  /** 공격 스틱 방향. null이면 자동 조준 */
  aim: { x: number; y: number } | null = null
  /** 공격 스틱을 튕기고 바로 떼어도 한 발은 나가도록 기억해 둔 방향 */
  flick: { x: number; y: number; until: number } | null = null
  touch = matchMedia('(pointer: coarse)').matches
  onDodge = () => {}
  onUlt = () => {}
  onPause = () => {}
  enabled = false
  /** 한 기기에서 둘이 할 때: 방향키는 2P가 씁니다 */
  duo = false
  private p2 = { dodge: false, ult: false }
  private pad = { dodge: false, ult: false }

  private keys = new Set<string>()
  private mouseFire = false
  private move: Stick | null = null
  private shoot: Stick | null = null
  private els: Record<'move' | 'shoot', HTMLElement>

  constructor(surface: HTMLElement, els: Record<'move' | 'shoot', HTMLElement>, dodge: HTMLElement, ult: HTMLElement) {
    this.els = els
    addEventListener('keydown', (e) => {
      if (e.code === 'Escape' || e.code === 'KeyP') { this.onPause(); return }
      if (!this.enabled || e.ctrlKey || e.metaKey) return
      if (/^(Arrow|Space|Enter|Slash)/.test(e.code)) e.preventDefault()
      if (e.repeat) return
      this.keys.add(e.code)
      if (this.duo && (e.code === 'ShiftRight' || e.code === 'Period')) this.p2.dodge = true
      if (this.duo && (e.code === 'Slash' || e.code === 'NumpadAdd')) this.p2.ult = true
      if (e.code === 'Space' || e.code === 'ShiftLeft') this.onDodge()
      if (e.code === 'KeyE' || e.code === 'KeyQ') this.onUlt()
    })
    addEventListener('keyup', (e) => this.keys.delete(e.code))
    addEventListener('blur', () => this.release())
    surface.addEventListener('contextmenu', (e) => e.preventDefault())
    surface.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return
      if (e.pointerType === 'mouse') {
        this.setTouch(false)
        this.setMouse(e)
        if (e.button === 0) this.mouseFire = true
        if (e.button === 2) this.onUlt()
        return
      }
      this.setTouch(true)
      this.mouse = null
      const s = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 }
      if (e.clientX < innerWidth * 0.5) { if (!this.move) { this.move = s; this.draw('move', s) } }
      else if (!this.shoot) { this.shoot = s; this.draw('shoot', s) }
    })
    addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') { if (this.enabled) this.setMouse(e); return }
      for (const k of ['move', 'shoot'] as const) {
        const s = this[k]
        if (s?.id !== e.pointerId) continue
        const dx = e.clientX - s.ox, dy = e.clientY - s.oy, l = Math.hypot(dx, dy), m = clamp(l / 52, 0, 1)
        s.x = l ? (dx / l) * m : 0
        s.y = l ? (dy / l) * m : 0
        this.draw(k, s)
      }
    })
    const up = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') { if (e.button === 0) this.mouseFire = false; return }
      for (const k of ['move', 'shoot'] as const) {
        const s = this[k]
        if (s?.id !== e.pointerId) continue
        if (k === 'shoot' && e.type === 'pointerup' && Math.hypot(s.x, s.y) > 0.3) this.flick = { x: s.x, y: s.y, until: performance.now() + 600 }
        this[k] = null
        this.draw(k, null)
      }
    }
    addEventListener('pointerup', up)
    addEventListener('pointercancel', up)
    const press = (el: HTMLElement, f: () => void) => el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (this.enabled) f() })
    press(dodge, () => this.onDodge())
    press(ult, () => this.onUlt())
    this.setTouch(this.touch)
  }

  private setTouch(t: boolean) { this.touch = t; document.body.classList.toggle('touch', t) }
  private setMouse(e: PointerEvent) { this.mouse = { x: (e.clientX / innerWidth) * 2 - 1, y: 1 - (e.clientY / innerHeight) * 2 } }

  private draw(k: 'move' | 'shoot', s: Stick | null) {
    const el = this.els[k]
    el.classList.toggle('on', !!s)
    if (!s) { el.style.cssText = ''; (el.firstElementChild as HTMLElement).style.transform = ''; return }
    el.style.cssText = `left:${s.ox}px;top:${s.oy}px;right:auto;bottom:auto`
    ;(el.firstElementChild as HTMLElement).style.transform = `translate(${s.x * 42}px,${s.y * 42}px)`
  }

  release() {
    this.keys.clear()
    this.mouseFire = false
    this.flick = null
    this.move = this.shoot = null
    this.draw('move', null)
    this.draw('shoot', null)
  }

  /** 게임패드: 왼쪽 스틱 이동, 오른쪽 스틱 조준 공격, A/RT 자동 공격, B 구르기, X/Y 필살기 */
  private readPad() {
    const g = navigator.getGamepads?.().find((p) => p?.connected)
    if (!g) return null
    const ax = (i: number) => (Math.abs(g.axes[i] ?? 0) > 0.18 ? g.axes[i] : 0), b = (...n: number[]) => n.some((i) => g.buttons[i]?.pressed)
    const aim = { x: ax(2), y: ax(3) }, aiming = Math.hypot(aim.x, aim.y) > 0.3, dodge = b(1, 4), ult = b(2, 3, 5)
    const out = { mx: ax(0) + +b(15) - +b(14), my: ax(1) + +b(13) - +b(12), fire: aiming || b(0, 7), aim: aiming ? aim : null, dodge: dodge && !this.pad.dodge, ult: ult && !this.pad.ult }
    this.pad = { dodge, ult }
    const l = Math.hypot(out.mx, out.my)
    if (l > 1) { out.mx /= l; out.my /= l }
    return out
  }

  /** 2P: 방향키 이동, Enter 자동 조준 공격, 오른쪽 Shift 구르기, / 필살기. 게임패드도 됩니다. */
  pollSecond() {
    const k = (c: string) => +this.keys.has(c), pad = this.readPad()
    let mx = k('ArrowRight') - k('ArrowLeft'), my = k('ArrowDown') - k('ArrowUp')
    const l = Math.hypot(mx, my)
    if (l > 1) { mx /= l; my /= l }
    const o = { mx, my, fire: this.keys.has('Enter') || this.keys.has('NumpadEnter'), aim: null as { x: number; y: number } | null, dodge: this.p2.dodge, ult: this.p2.ult }
    this.p2 = { dodge: false, ult: false }
    if (!pad) return o
    return { mx: l ? mx : pad.mx, my: l ? my : pad.my, fire: o.fire || pad.fire, aim: pad.aim, dodge: o.dodge || pad.dodge, ult: o.ult || pad.ult }
  }

  poll() {
    const k = (...c: string[]) => (c.some((x) => this.keys.has(x)) ? 1 : 0), ar = this.duo ? '' : 'Arrow'
    let x = k('KeyD', `${ar}Right`) - k('KeyA', `${ar}Left`), y = k('KeyS', `${ar}Down`) - k('KeyW', `${ar}Up`)
    const l = Math.hypot(x, y)
    if (l > 1) { x /= l; y /= l }
    if (this.move) { x = this.move.x; y = this.move.y }
    this.mx = x
    this.my = y
    const auto = k('KeyJ') === 1
    this.fire = this.mouseFire || auto || !!this.shoot
    const s = this.shoot
    this.aim = s && Math.hypot(s.x, s.y) > 0.3 ? { x: s.x, y: s.y } : null
    const pad = this.duo ? null : this.readPad()
    if (pad) {
      if (pad.mx || pad.my) { this.mx = pad.mx; this.my = pad.my }
      if (pad.fire) { this.fire = true; this.mouse = null; this.aim = pad.aim }
      if (pad.dodge) this.onDodge()
      if (pad.ult) this.onUlt()
    }
    if (this.flick && (s || performance.now() > this.flick.until)) this.flick = null
    if (this.flick) { this.fire = true; this.aim = this.flick }
    if (auto) this.mouse = null
  }
}
