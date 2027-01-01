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
      if (/^(Arrow|Space)/.test(e.code)) e.preventDefault()
      if (e.repeat) return
      this.keys.add(e.code)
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

  poll() {
    const k = (...c: string[]) => (c.some((x) => this.keys.has(x)) ? 1 : 0)
    let x = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'), y = k('KeyS', 'ArrowDown') - k('KeyW', 'ArrowUp')
    const l = Math.hypot(x, y)
    if (l > 1) { x /= l; y /= l }
    if (this.move) { x = this.move.x; y = this.move.y }
    this.mx = x
    this.my = y
    const auto = k('KeyJ') === 1
    this.fire = this.mouseFire || auto || !!this.shoot
    const s = this.shoot
    this.aim = s && Math.hypot(s.x, s.y) > 0.3 ? { x: s.x, y: s.y } : null
    if (this.flick && (s || performance.now() > this.flick.until)) this.flick = null
    if (this.flick) { this.fire = true; this.aim = this.flick }
    if (auto) this.mouse = null
  }
}
