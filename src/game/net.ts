import { databaseUrl } from '../planner/config'

// 두 기기를 WebRTC로 직접 잇습니다. 통신망이 막아서 안 되면(이동통신에서 흔합니다) Firebase를 거쳐 주고받습니다.
// 어느 길로 갈지는 방장이 정합니다. 직접 이어지면 방을 바로 지우고, 거쳐 갈 때는 끝날 때 지웁니다.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const LEN = 6
const url = (code: string, leaf = '') => `${databaseUrl}/rooms/${code}${leaf}.json`

export class NetError extends Error {
  /** 규칙이 막은 것 (방이 지워졌거나 규칙이 예전 것) */
  denied = false
}
export type Link = {
  host: boolean
  /** 순서대로 반드시 도착하는 메시지 */
  send(m: unknown): void
  /** 늦으면 버려도 되는 상태. 밀려 있으면 보내지 않습니다. */
  cast(m: unknown): void
  onMsg: (m: unknown[]) => void
  onState: (m: unknown[]) => void
  onClose: () => void
  close(): void
}

/** 코드만 넣어도, 초대 링크를 통째로 붙여 넣어도 찾아냅니다. */
export const readRoom = (t: string) => t.toUpperCase().match(/(?:ROOM=|^\s*)([A-HJ-NP-Z2-9]{6})(?![A-Z0-9])/)?.[1] ?? null

async function call(u: string, init?: RequestInit): Promise<unknown> {
  let r: Response
  try { r = await fetch(u, { ...init, signal: AbortSignal.timeout(12_000) }) } catch { throw new NetError('인터넷에 연결할 수 없어요. 연결을 확인해 주세요.') }
  if (r.status === 401 || r.status === 403) { const e = new NetError('Firebase의 게임방 규칙이 없거나 예전 것이에요. 새 규칙을 붙여 넣어 주세요.'); e.denied = true; throw e }
  if (!r.ok) throw new NetError('연결 서버가 응답하지 않아요. 잠시 뒤 다시 해 주세요.')
  return r.status === 204 ? null : r.json()
}

const num = (_: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)

function peer() {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] })
  const ev = pc.createDataChannel('ev', { negotiated: true, id: 0 })
  const st = pc.createDataChannel('st', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 })
  return { pc, ev, st }
}

/** 접속 후보를 다 모은 뒤 한 번에 보냅니다. */
async function describe(pc: RTCPeerConnection, d: RTCSessionDescriptionInit): Promise<string> {
  await pc.setLocalDescription(d)
  if (pc.iceGatheringState !== 'complete')
    await new Promise<void>((ok) => { setTimeout(ok, 2500); pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') ok() }) })
  return JSON.stringify(pc.localDescription)
}

/** 게임이 받을 준비를 하기 전에 온 메시지는 모아 두었다가 건넵니다. */
function inbox() {
  let f: ((m: unknown[]) => void) | null = null
  const held: unknown[][] = []
  return {
    get fn() { return f ?? (() => {}) },
    set fn(g: (m: unknown[]) => void) { f = g; for (const m of held.splice(0)) g(m) },
    push(m: unknown) { if (Array.isArray(m)) { if (f) f(m); else held.push(m) } },
  }
}

/** 직접 이어진 길 */
function direct({ pc, ev, st }: ReturnType<typeof peer>, host: boolean): Link {
  let dead = false, gone = 0
  const box = inbox(), end = () => { if (dead) return; dead = true; pc.close(); l.onClose() }
  // 창을 닫으면 친구가 바로 알 수 있게 합니다.
  addEventListener('pagehide', (e) => { if (!e.persisted) pc.close() })
  const l: Link = {
    host,
    send: (m) => { if (ev.readyState === 'open') ev.send(JSON.stringify(m, num)) },
    cast: (m) => { if (st.readyState === 'open' && st.bufferedAmount < 24_000) st.send(JSON.stringify(m, num)) },
    get onMsg() { return box.fn }, set onMsg(f) { box.fn = f },
    onState: () => {}, onClose: () => {},
    close: () => { dead = true; pc.close() },
  }
  ev.onmessage = (e) => box.push(JSON.parse(String(e.data)))
  st.onmessage = (e) => { const m: unknown = JSON.parse(String(e.data)); if (Array.isArray(m)) l.onState(m) }
  ev.onclose = end
  pc.onconnectionstatechange = () => {
    clearTimeout(gone)
    if (pc.connectionState === 'failed') end()
    // 와이파이가 잠깐 흔들린 정도면 기다려 봅니다.
    if (pc.connectionState === 'disconnected') gone = window.setTimeout(end, 8000)
  }
  return l
}

/** 묶음: [번호, 받은 사건 수, 첫 사건의 순번, 사건들, 최신 상태] */
type Batch = [number, number, number, unknown[], unknown[] | 0]
const TICK = 65, QUIET = 25_000, MAX = 50_000

/**
 * Firebase를 거쳐 가는 길. 각자 자기 칸(h: 방장, g: 손님)에 묶음을 덮어쓰고 상대 칸을 지켜봅니다.
 * 중간 묶음은 건너뛸 수 있으므로, 사건은 상대가 받았다고 할 때까지 계속 넣습니다.
 */
function relay(code: string, host: boolean): { link: Link; met: Promise<void>; feed: (data: unknown) => void } {
  const mine = url(code, host ? '/h' : '/g'), box = inbox()
  let dead = false, n = 0, seen = -1, got = 0, acked = -1, base = 0, flying = 0, state: unknown = 0, fresh = false, sentTop = 0
  let heard = performance.now(), sentAt = -1e9, beat = heard, why: (e: unknown) => void = () => {}, hello = () => {}
  const out: string[] = []
  const met = new Promise<void>((ok, no) => { hello = ok; why = no })
  met.catch(() => {})
  const drop = (e?: PageTransitionEvent) => { if (!e?.persisted) void fetch(url(code), { method: 'DELETE', keepalive: true }).catch(() => {}) }
  const stop = () => { dead = true; clearInterval(timer); src.close(); removeEventListener('pagehide', drop); drop() }
  const end = (e?: unknown) => { if (dead) return; stop(); why(e ?? new NetError('친구와 연결이 끊겼어요. 방을 새로 만들어 주세요.')); l.onClose() }

  const feed = (data: unknown) => {
    // 상대가 나가면서 방을 지웠습니다.
    if (data === null) { if (seen >= 0) end(); return }
    if (dead || typeof data !== 'string') return
    const [k, ack, from, evs, st] = JSON.parse(data) as Batch
    if (k <= seen) return
    seen = k
    heard = performance.now()
    const done = ack - base
    if (done > 0) { out.splice(0, done); base = ack }
    hello()
    for (let i = Math.max(0, got - from); i < evs.length && !dead; i++) { got++; box.push(evs[i]) }
    if (st && !dead) l.onState(st)
  }
  const src = new EventSource(url(code, host ? '/g' : '/h'))
  src.addEventListener('put', (e) => feed((JSON.parse((e as MessageEvent<string>).data) as { data: unknown }).data))

  const pump = () => {
    const now = performance.now()
    // 화면이 꺼졌다 돌아온 것이면 그동안 못 들은 것은 세지 않습니다.
    if (now - beat > 3000) heard = now
    beat = now
    if (now - heard > QUIET) { end(); return }
    const unsent = base + out.length > sentTop
    if (flying >= 3 || !(fresh || unsent || got > acked || now - sentAt > (out.length ? 400 : 4000))) return
    let take = 0, size = 0
    while (take < out.length && size + out[take].length < MAX) size += out[take++].length
    const ack = got, body = `[${n++},${ack},${base},[${out.slice(0, take).join()}],${JSON.stringify(state, num)}]`
    sentTop = base + take
    acked = ack
    fresh = false
    sentAt = now
    flying++
    call(`${mine}?print=silent`, { method: 'PUT', body: JSON.stringify(body) })
      .catch((e: unknown) => { if (e instanceof NetError && e.denied) end(seen < 0 ? e : undefined) })
      .finally(() => { flying-- })
  }
  const timer = window.setInterval(pump, TICK)
  addEventListener('pagehide', drop)
  const l: Link = {
    host,
    send: (m) => { if (!dead) out.push(JSON.stringify(m, num)) },
    cast: (m) => { state = m; fresh = true },
    get onMsg() { return box.fn }, set onMsg(f) { box.fn = f },
    onState: () => {}, onClose: () => {},
    close: () => { if (!dead) stop() },
  }
  pump()
  return { link: l, met, feed }
}

const wait = (ms: number) => new Promise<void>((ok) => { setTimeout(ok, ms) })
const isOpen = (ch: RTCDataChannel) => new Promise<void>((ok) => { if (ch.readyState === 'open') ok(); else ch.addEventListener('open', () => ok()) })

/** 방을 만듭니다. ready는 친구가 들어오면 끝납니다. */
export async function hostRoom(note: (text: string) => void): Promise<{ code: string; ready: Promise<Link>; cancel: () => void }> {
  if (!('RTCPeerConnection' in window)) throw new NetError('이 브라우저에서는 기기 연결을 쓸 수 없어요.')
  const code = Array.from(crypto.getRandomValues(new Uint8Array(LEN)), (b) => LETTERS[b % 32]).join('')
  const p = peer()
  const drop = (e?: PageTransitionEvent) => { if (!e?.persisted) void fetch(url(code), { method: 'DELETE', keepalive: true }).catch(() => {}) }
  let src: EventSource | null = null, look = () => {}, via: Link | null = null
  const unwatch = () => { src?.close(); document.removeEventListener('visibilitychange', look); removeEventListener('pagehide', drop) }
  const cancel = () => { unwatch(); p.pc.close(); via?.close(); drop() }
  try {
    await call(`${url(code)}?print=silent`, { method: 'PUT', body: JSON.stringify({ offer: await describe(p.pc, await p.pc.createOffer()) }) })
  } catch (e) { p.pc.close(); throw e }
  addEventListener('pagehide', drop)
  const ready = (async () => {
    const answer = await new Promise<string>((ok) => {
      const take = (d: unknown) => { if (typeof d === 'string') ok(d) }
      src = new EventSource(url(code, '/answer'))
      src.addEventListener('put', (e) => take((JSON.parse((e as MessageEvent<string>).data) as { data: unknown }).data))
      // 초대 링크를 보내고 돌아오면 그사이 온 답을 직접 확인합니다.
      look = () => { if (!document.hidden) call(url(code, '/answer')).then(take, () => {}) }
      document.addEventListener('visibilitychange', look)
    })
    unwatch()
    note('친구가 들어왔어요. 연결하는 중…')
    await p.pc.setRemoteDescription(JSON.parse(answer) as RTCSessionDescriptionInit).catch(() => {})
    if (await Promise.race([isOpen(p.ev).then(() => true), wait(6000).then(() => false)])) {
      const link = direct(p, true)
      link.send(['direct'])
      drop()
      return link
    }
    p.pc.close()
    note('다른 길로 연결하는 중…')
    const r = relay(code, true)
    via = r.link
    await r.met
    return r.link
  })()
  return { code, ready, cancel }
}

/** 방에 들어갑니다. 방장이 초대 링크를 보내느라 다른 앱에 있을 수 있어서 넉넉히 기다립니다. */
export async function joinRoom(code: string, note: (text: string) => void, left: () => boolean): Promise<Link> {
  if (!('RTCPeerConnection' in window)) throw new NetError('이 브라우저에서는 기기 연결을 쓸 수 없어요.')
  const room = (await call(url(code))) as { offer?: string; answer?: string } | null
  if (!room?.offer) throw new NetError('그런 방이 없어요. 코드를 다시 확인해 주세요.')
  if (room.answer) throw new NetError('이미 친구가 들어간 방이에요. 방을 새로 만들어 주세요.')
  const p = peer()
  let link: Link | null = null
  p.ev.onmessage = () => { link ??= direct(p, false) }
  try {
    await p.pc.setRemoteDescription(JSON.parse(room.offer) as RTCSessionDescriptionInit)
    await call(`${url(code, '/answer')}?print=silent`, { method: 'PUT', body: JSON.stringify(await describe(p.pc, await p.pc.createAnswer())) })
    const t0 = performance.now()
    let none = 0
    while (!link) {
      await wait(700)
      if (link) break
      if (left()) throw new NetError('')
      const t = performance.now() - t0
      if (t > 180_000) throw new NetError('친구가 응답하지 않아요. 방을 새로 만들어 다시 해 주세요.')
      if (t > 9000) note('친구가 게임 화면으로 돌아오기를 기다리는 중…')
      const now = (await call(url(code)).catch(() => room)) as { h?: string } | null
      // 직접 이어져서 지워진 것일 수도 있어 몇 번 더 봅니다.
      if (!now) { if (++none > 5) throw new NetError('방이 닫혔어요. 친구에게 새로 만들어 달라고 해 주세요.'); continue }
      if (now.h && !link) {
        p.ev.onmessage = null
        p.pc.close()
        const r = relay(code, false)
        link = r.link
        r.feed(now.h)
      }
    }
    return link
  } catch (e) { p.pc.close(); throw e }
}
