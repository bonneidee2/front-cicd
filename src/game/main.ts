import * as THREE from 'three'
import './game.css'
import { Sound } from './audio'
import { HEROES, LAST_WAVE, LEVELS, type Upgrade, STARS } from './data'
import { FX } from './fx'
import { Game, type Hud, type Mode } from './game'
import type { Spot } from './world'
import { Input } from './input'
import { hostRoom, joinRoom, NetError, readRoom, type Link } from './net'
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

  let bannerT = 0, mode: Mode = 'solo', link: Link | null = null, hero2 = 1, mateHero = 0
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
    arm(a) {
      show('arm', !!a)
      if (!a) return
      $('armN').textContent = `${a.name} ${'★'.repeat(a.lv)}${a.plus ? ` +${a.plus}` : ''}`
      $('armK').style.transform = `scaleX(${a.k})`
      $('armT').textContent = a.text
      $('arm').style.setProperty('--c', STARS[a.lv - 1].css)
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
    wait(on) { show('wait', on) },
    mate(m) {
      show('mate', !!m)
      if (!m) return
      $('mateN').textContent = m.hp > 0 ? m.name : `${m.name} 쓰러짐`
      $('mateHp').style.transform = `scaleX(${m.hp})`
      $('mateUlt').style.transform = `scaleX(${m.ult})`
      $('mate').classList.toggle('down', m.hp <= 0)
    },
    choose(list, taken, title, done) {
      input.enabled = false
      $('pickT').textContent = title
      $('cards').replaceChildren(...list.map((u) => card(u, taken, () => {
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
      const isBest = mode === 'solo' && s.score > save.best
      if (isBest) { save.best = s.score; store() }
      $('overT').textContent = win ? (mode === 'solo' ? '유적을 지켜 냈어요!' : '둘이서 지켜 냈어요!') : '아쉽다, 한 번 더!'
      $('overS').textContent = win ? '거암왕을 쓰러뜨렸어요.' : `웨이브 ${s.wave}까지 버텼어요.`
      const rows: [string, string][] = [['점수', s.score.toLocaleString()], ['물리친 적', String(s.kills)], ['최고 연속', String(s.combo)], ['시간', `${Math.floor(s.time / 60)}분 ${Math.floor(s.time % 60)}초`]]
      $('stats').replaceChildren(...rows.map(([k, v]) => { const d = document.createElement('div'), a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = v; d.append(a, b); return d }))
      show('newBest', isBest)
      show('endless', win && mode !== 'guest')
      show('again', mode !== 'guest')
      show('guestNote', mode === 'guest')
      show('over', true)
      show('hud', false)
    },
  }
  const card = (u: Upgrade, taken: Map<string, number>, pick: () => void) => {
    const b = document.createElement('button')
    b.className = 'card'
    b.style.setProperty('--c', u.tint)
    const n = taken.get(u.id) ?? 0, gem = document.createElement('i'), h = document.createElement('b'), p = document.createElement('span'), lv = document.createElement('small')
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
    link?.send(['hero', i])
  }
  const begin = () => {
    snd.unlock()
    show('menu', false)
    show('over', false)
    show('hud', true)
    show('duo', false)
    input.enabled = true
    input.duo = mode === 'duo'
    const second = mode === 'duo' ? HEROES[hero2] : mode === 'host' ? HEROES[mateHero] : null
    game.second = mode === 'duo' ? () => input.pollSecond() : null
    game.start(second ? [HEROES[save.hero], second] : HEROES[save.hero], save.level, mode)
  }
  const toMenu = () => {
    hangUp()
    mode = 'solo'
    input.duo = false
    setPause(false)
    show('wait', false)
    show('mate', false)
    input.release()
    input.enabled = false
    show('over', false); show('pick', false); show('hud', false); show('menu', true)
    game.menu()
    mark()
  }
  const setPause = (on: boolean, told = false) => {
    if (on === game.paused || (on && game.state !== 'play')) return
    if (!told) link?.send(['pause', on])
    game.paused = on
    input.release()
    input.enabled = !on && game.state === 'play'
    show('pause', on)
    snd.suspend(on)
  }
  const mute = () => { save.muted = !save.muted; store(); snd.setMuted(save.muted); label() }
  const label = () => { for (const b of document.querySelectorAll('.mute')) { b.textContent = save.muted ? '소리 켜기' : '소리 끄기' } }
  $('start').addEventListener('click', () => { mode = 'solo'; begin() })
  $('again').addEventListener('click', begin)
  $('home').addEventListener('click', toMenu)
  $('quit').addEventListener('click', toMenu)
  $('resume').addEventListener('click', () => setPause(false))
  $('pauseBtn').addEventListener('click', () => setPause(true))
  $('endless').addEventListener('click', () => { show('over', false); show('hud', true); input.enabled = true; link?.send(['resume']); game.goEndless() })
  document.querySelectorAll('.mute').forEach((b) => b.addEventListener('click', mute))
  input.onPause = () => setPause(!game.paused)
  document.addEventListener('visibilitychange', () => { if (document.hidden) { setPause(true); snd.suspend(true) } else if (!game.paused) snd.suspend(false) })
  addEventListener('resize', () => post.resize())

  // ── 둘이 하기 ──
  const panel = (id: string) => { for (const p of ['duoPick', 'duoLocal', 'duoHost', 'duoJoin', 'duoGuest']) show(p, p === id); $('netMsg').textContent = '' }
  let cancelRoom: (() => void) | null = null, ticket = 0
  const hangUp = () => { ticket++; cancelRoom?.(); cancelRoom = null; link?.close(); link = null; game.connect(null) }
  const say = (e: unknown) => { $('netMsg').textContent = e instanceof NetError ? e.message : '연결하지 못했어요. 잠시 뒤 다시 해 주세요.'; if (!(e instanceof NetError)) console.error(e) }
  const openDuo = () => { snd.unlock(); snd.play('ui'); hangUp(); panel('duoPick'); show('duo', true) }
  const heroes2 = HEROES.map((h, i) => {
    const b = document.createElement('button')
    b.textContent = h.name
    b.style.setProperty('--c', h.color)
    b.addEventListener('click', () => { snd.play('ui'); hero2 = i; mark2() })
    $('heroes2').append(b)
    return b
  })
  const mark2 = () => heroes2.forEach((b, i) => b.setAttribute('aria-pressed', String(i === hero2)))
  mark2()

  const attach = (l: Link) => {
    link = l
    game.connect(l)
    l.onState = (m) => game.onState(m)
    l.onMsg = (m) => {
      switch (m[0]) {
        case 'hero':
          if (!HEROES[m[1] as number]) break
          mateHero = m[1] as number
          $('mateHero').textContent = $('hostHero').textContent = `친구는 ${HEROES[mateHero].name}`
          break
        case 'start': {
          mode = 'guest'
          const hs = (m[1] as string[]).map((id) => HEROES.find((h) => h.id === id) ?? HEROES[0])
          for (const id of ['menu', 'over', 'duo', 'pick', 'pause']) show(id, false)
          show('hud', true)
          input.enabled = true
          input.duo = false
          snd.suspend(false)
          game.start(hs, m[2] as number, 'guest', m[3] as Spot[])
          break
        }
        case 'resume': show('over', false); show('hud', true); input.enabled = true; break
        case 'pause': setPause(!!m[1], true); break
        default: game.onMsg(m)
      }
    }
    l.onClose = () => {
      link = null
      if (game.paused) setPause(false, true)
      if (mode === 'host' && game.state !== 'menu') { mode = 'solo'; game.dropMate(); return }
      const was = mode
      toMenu()
      show('duo', true)
      panel('duoPick')
      $('netMsg').textContent = was === 'guest' ? '친구와 연결이 끊겼어요.' : '친구가 나갔어요.'
    }
    l.send(['hero', save.hero])
  }
  $('two').addEventListener('click', openDuo)
  $('duoClose').addEventListener('click', () => { hangUp(); show('duo', false) })
  $('goLocal').addEventListener('click', () => { snd.play('ui'); panel('duoLocal') })
  $('startLocal').addEventListener('click', () => { mode = 'duo'; begin() })
  $('goHost').addEventListener('click', async () => {
    snd.play('ui')
    const t = ++ticket
    $('netMsg').textContent = '방을 만드는 중…'
    try {
      const room = await hostRoom((x) => { if (t === ticket) $('hostHero').textContent = x })
      if (t !== ticket) { room.cancel(); return }
      cancelRoom = room.cancel
      panel('duoHost')
      $('code').textContent = room.code
      $('hostHero').textContent = '링크를 보낸 뒤 이 화면으로 돌아와 기다려 주세요.'
      $<HTMLButtonElement>('startHost').disabled = true
      const l = await room.ready
      if (t !== ticket) { l.close(); return }
      cancelRoom = null
      mode = 'host'
      attach(l)
      snd.play('ready')
      $<HTMLButtonElement>('startHost').disabled = false
    } catch (e) { if (t === ticket) { panel('duoPick'); say(e) } }
  })
  $('startHost').addEventListener('click', () => { if (link) { mode = 'host'; begin() } })
  $('copy').addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}#room=${$('code').textContent}`
    try {
      if (navigator.share && coarse) await navigator.share({ title: '룬버스트', text: '같이 하자!', url })
      else { await navigator.clipboard.writeText(url); $('netMsg').textContent = '초대 링크를 복사했어요. 친구에게 보내 주세요.' }
    } catch { $('netMsg').textContent = '링크를 보내지 못했어요. 코드를 직접 알려 주세요.' }
  })
  const code = $<HTMLInputElement>('codeIn')
  $('goJoin').addEventListener('click', () => { snd.play('ui'); panel('duoJoin'); code.focus() })
  $('duoJoin').addEventListener('submit', async (e) => {
    e.preventDefault()
    const c = readRoom(code.value), t = ++ticket
    if (!c) { $('netMsg').textContent = '코드 6자리를 넣어 주세요.'; return }
    $('netMsg').textContent = '친구 방에 들어가는 중…'
    try {
      const l = await joinRoom(c, (x) => { if (t === ticket) $('netMsg').textContent = x }, () => t !== ticket)
      if (t !== ticket) { l.close(); return }
      snd.unlock()
      panel('duoGuest')
      mode = 'guest'
      attach(l)
      snd.play('ready')
    } catch (err) { if (t === ticket) say(err) }
  })

  label()
  choose(save.hero)
  game.warm()
  show('loading', false)
  show('menu', true)
  const invited = readRoom(location.hash.replace(/^#room=/i, 'ROOM='))
  if (invited) {
    history.replaceState(null, '', location.pathname)
    show('duo', true)
    panel('duoJoin')
    code.value = invited
  }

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
  if (import.meta.env.DEV) Object.assign(window, { __rb: { link: () => link, game, post, input, renderer, HEROES } })
}

// 첫 글자가 먼저 그려진 뒤 무거운 준비를 시작합니다.
requestAnimationFrame(() => setTimeout(() => {
  try { boot() } catch (e) {
    console.error(e)
    $('loading').textContent = '3D 화면을 켤 수 없어요. 다른 브라우저나 최신 기기에서 열어 주세요.'
  }
}, 30))
