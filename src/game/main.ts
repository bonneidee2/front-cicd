import * as THREE from 'three'
import './game.css'
import { Sound } from './audio'
import { HEROES, LAST_WAVE, LEVELS, type Upgrade } from './data'
import { FX } from './fx'
import { Game, type Hud } from './game'
import { Input } from './input'
import { Post } from './post'
import { makeNoise } from './util'
import { World } from './world'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const SAVE = 'runeburst:v1'
type Save = { hero: number; level: number; best: number; muted: boolean }
const save: Save = { hero: 0, level: 1, best: 0, muted: false }
try { Object.assign(save, JSON.parse(localStorage.getItem(SAVE) ?? '{}')) } catch { /* 저장소를 못 쓰면 기본값으로 */ }
if (!HEROES[save.hero]) save.hero = 0
if (!LEVELS[save.level]) save.level = 1
const store = () => { try { localStorage.setItem(SAVE, JSON.stringify(save)) } catch { /* 무시 */ } }

const show = (id: string, on: boolean) => { $(id).hidden = !on }

function boot() {
  const canvas = $<HTMLCanvasElement>('gl')
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(40, 1, 0.5, 260)
  const noise = makeNoise(), world = new World(scene, renderer, noise), fx = new FX(scene, cam, noise)
  const coarse = matchMedia('(pointer: coarse)').matches
  const post = new Post(renderer, scene, cam, world.sun, fx, coarse ? 1 : 2)
  const snd = new Sound()
  snd.muted = save.muted
  const input = new Input($('overlay'), { move: $('stickL'), shoot: $('stickR') }, $('dodge'), $('ult'))

  let bannerT = 0
  const hud: Hud = {
    hp(v, max) {
      const k = Math.max(0, v / max)
      $('hpFill').style.transform = $('hpLag').style.transform = `scaleX(${k})`
      $('hpText').textContent = `${Math.ceil(v)} / ${max}`
      $('hp').classList.toggle('low', k < 0.3)
    },
    ult(k, ready) { $('ult').style.setProperty('--k', String(k)); $('ult').classList.toggle('ready', ready) },
    dodge(k) { $('dodge').style.setProperty('--k', String(k)); $('dodge').classList.toggle('ready', k >= 1) },
    wave(n, left, endless) { $('waveN').textContent = endless || n > LAST_WAVE ? `무한 웨이브 ${n}` : `웨이브 ${n} / ${LAST_WAVE}`; $('left').textContent = `남은 적 ${left}` },
    combo(n) {
      const el = $('combo')
      el.hidden = n < 3
      if (n < 3) return
      $('comboN').textContent = String(n)
      el.classList.remove('pop')
      void el.offsetWidth
      el.classList.add('pop')
    },
    banner(title, sub) {
      const el = $('banner')
      $('bannerT').textContent = title
      $('bannerS').textContent = sub
      el.hidden = false
      el.classList.remove('go')
      void el.offsetWidth
      el.classList.add('go')
      clearTimeout(bannerT)
      bannerT = window.setTimeout(() => { el.hidden = true }, 2300)
    },
    boss(k) { show('boss', k !== null); if (k !== null) $('bossFill').style.transform = `scaleX(${k})` },
    choose(list, done) {
      input.enabled = false
      $('cards').replaceChildren(...list.map((u) => card(u, () => {
        show('pick', false)
        input.enabled = true
        snd.play('ready')
        done(u)
      })))
      show('pick', true)
      // 연타 중에 실수로 고르지 않도록 잠깐 막습니다.
      $('pick').classList.add('lock')
      setTimeout(() => { $('pick').classList.remove('lock'); ($('cards').firstElementChild as HTMLElement | null)?.focus({ preventScroll: true }) }, 450)
    },
    over(win, s) {
      input.enabled = false
      const isBest = s.score > save.best
      if (isBest) { save.best = s.score; store() }
      $('overT').textContent = win ? '유적을 지켜 냈어요!' : '아쉽다, 한 번 더!'
      $('overS').textContent = win ? '거암왕을 쓰러뜨렸어요.' : `웨이브 ${s.wave}까지 버텼어요.`
      const rows: [string, string][] = [['점수', s.score.toLocaleString()], ['물리친 적', String(s.kills)], ['최고 연속', String(s.combo)], ['시간', `${Math.floor(s.time / 60)}분 ${Math.floor(s.time % 60)}초`]]
      $('stats').replaceChildren(...rows.map(([k, v]) => { const d = document.createElement('div'), a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = v; d.append(a, b); return d }))
      show('newBest', isBest)
      show('endless', win)
      show('over', true)
      show('hud', false)
    },
  }
  const card = (u: Upgrade, pick: () => void) => {
    const b = document.createElement('button')
    b.className = 'card'
    b.style.setProperty('--c', u.tint)
    const n = game.taken.get(u.id) ?? 0, gem = document.createElement('i'), h = document.createElement('b'), p = document.createElement('span'), lv = document.createElement('small')
    h.textContent = u.name
    p.textContent = u.text
    lv.textContent = n ? `${n + 1}단계` : u.rare ? '희귀' : '새 룬'
    b.append(gem, h, p, lv)
    b.addEventListener('click', pick, { once: true })
    return b
  }

  const game = new Game({ scene, cam, fx, world, post, snd, input, hud, overlay: $<HTMLCanvasElement>('overlay') })

  // ── 메뉴 ──
  const heroBtns = HEROES.map((h, i) => {
    const b = document.createElement('button')
    b.textContent = h.name
    b.style.setProperty('--c', h.color)
    b.addEventListener('click', () => { snd.unlock(); snd.play('ui'); choose(i) })
    $('heroes').append(b)
    return b
  })
  const lvBtns = LEVELS.map((l, i) => {
    const b = document.createElement('button')
    b.textContent = l.name
    b.addEventListener('click', () => { snd.unlock(); snd.play('ui'); save.level = i; store(); mark() })
    $('levels').append(b)
    return b
  })
  const mark = () => {
    heroBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(i === save.hero)))
    lvBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(i === save.level)))
    $('best').textContent = save.best ? `최고 점수 ${save.best.toLocaleString()}` : ''
  }
  const choose = (i: number) => {
    save.hero = i
    store()
    const h = HEROES[i]
    document.body.style.setProperty('--hero', h.color)
    $('hName').textContent = h.name
    $('hRole').textContent = h.role
    $('hAtk').textContent = h.attack
    $('hUltN').textContent = h.ultName
    $('hUlt').textContent = h.ult
    h.bars.forEach((v, k) => { $(`bar${k}`).style.setProperty('--v', String(v / 5)) })
    mark()
    game.setHero(h)
  }
  const begin = () => {
    snd.unlock()
    show('menu', false)
    show('over', false)
    show('hud', true)
    input.enabled = true
    game.start(HEROES[save.hero], save.level)
  }
  const toMenu = () => {
    setPause(false)
    input.release()
    input.enabled = false
    show('over', false); show('pick', false); show('hud', false); show('menu', true)
    game.menu()
    mark()
  }
  const setPause = (on: boolean) => {
    if (on && game.state !== 'play') return
    game.paused = on
    input.release()
    input.enabled = !on && game.state === 'play'
    show('pause', on)
    snd.suspend(on)
  }
  const mute = () => { save.muted = !save.muted; store(); snd.setMuted(save.muted); label() }
  const label = () => { for (const b of document.querySelectorAll('.mute')) { b.textContent = save.muted ? '소리 켜기' : '소리 끄기' } }
  $('start').addEventListener('click', begin)
  $('again').addEventListener('click', begin)
  $('home').addEventListener('click', toMenu)
  $('quit').addEventListener('click', toMenu)
  $('resume').addEventListener('click', () => setPause(false))
  $('pauseBtn').addEventListener('click', () => setPause(true))
  $('endless').addEventListener('click', () => { show('over', false); show('hud', true); input.enabled = true; game.goEndless() })
  document.querySelectorAll('.mute').forEach((b) => b.addEventListener('click', mute))
  input.onPause = () => setPause(!game.paused)
  document.addEventListener('visibilitychange', () => { if (document.hidden) { setPause(true); snd.suspend(true) } else if (!game.paused) snd.suspend(false) })
  addEventListener('resize', () => post.resize())
  label()
  choose(save.hero)
  game.warm()
  show('loading', false)
  show('menu', true)

  let last = performance.now()
  renderer.setAnimationLoop(() => {
    const now = performance.now(), ms = now - last
    last = now
    if (game.paused) return
    game.update(ms / 1000)
    post.render(ms / 1000)
    game.overlay()
    snd.tick()
    post.watch(ms)
  })
  if (import.meta.env.DEV) Object.assign(window, { __rb: { game, post, input, renderer, HEROES } })
}

// 첫 글자가 먼저 그려진 뒤 무거운 준비를 시작합니다.
requestAnimationFrame(() => setTimeout(() => {
  try { boot() } catch (e) {
    console.error(e)
    $('loading').textContent = '3D 화면을 켤 수 없어요. 다른 브라우저나 최신 기기에서 열어 주세요.'
  }
}, 30))
