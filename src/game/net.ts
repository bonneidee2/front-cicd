import { databaseUrl } from '../planner/config'

// 두 기기를 WebRTC로 직접 잇습니다. Firebase는 처음 만날 때 접속 정보를 주고받는 데만 쓰고, 연결되면 지웁니다.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const LEN = 6
const url = (code: string, leaf = '') => `${databaseUrl}/rooms/${code}${leaf}.json`

export class NetError extends Error {}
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
  if (r.status === 401 || r.status === 403) throw new NetError('게임방 규칙이 아직 켜지지 않았어요. Firebase 규칙을 먼저 바꿔 주세요.')
  if (!r.ok) throw new NetError('연결 서버가 응답하지 않아요. 잠시 뒤 다시 해 주세요.')
  return r.status === 204 ? null : r.json()
}

const num = (_: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)

function peer() {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] })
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

function linkOf({ pc, ev, st }: ReturnType<typeof peer>, host: boolean): Link {
  let dead = false, gone = 0
  const end = () => { if (dead) return; dead = true; pc.close(); l.onClose() }
  const l: Link = {
    host,
    send: (m) => { if (ev.readyState === 'open') ev.send(JSON.stringify(m, num)) },
    cast: (m) => { if (st.readyState === 'open' && st.bufferedAmount < 24_000) st.send(JSON.stringify(m, num)) },
    onMsg: () => {}, onState: () => {}, onClose: () => {},
    close: () => { dead = true; pc.close() },
  }
  const take = (e: MessageEvent, f: (m: unknown[]) => void) => { const m: unknown = JSON.parse(String(e.data)); if (Array.isArray(m)) f(m) }
  ev.onmessage = (e) => take(e, (m) => l.onMsg(m))
  st.onmessage = (e) => take(e, (m) => l.onState(m))
  ev.onclose = end
  pc.onconnectionstatechange = () => {
    clearTimeout(gone)
    if (pc.connectionState === 'failed') end()
    // 와이파이가 잠깐 흔들린 정도면 기다려 봅니다.
    if (pc.connectionState === 'disconnected') gone = window.setTimeout(end, 6000)
  }
  return l
}

const opened = (ch: RTCDataChannel, ms: number) => new Promise<void>((ok, no) => {
  if (ch.readyState === 'open') { ok(); return }
  const t = setTimeout(() => no(new NetError('친구 기기와 연결하지 못했어요. 둘 다 같은 와이파이에 연결하고 다시 해 주세요.')), ms)
  ch.addEventListener('open', () => { clearTimeout(t); ok() })
})

/** 방을 만듭니다. ready는 친구가 들어오면 끝납니다. */
export async function hostRoom(): Promise<{ code: string; ready: Promise<Link>; cancel: () => void }> {
  if (!('RTCPeerConnection' in window)) throw new NetError('이 브라우저에서는 기기 연결을 쓸 수 없어요.')
  const code = Array.from(crypto.getRandomValues(new Uint8Array(LEN)), (b) => LETTERS[b % 32]).join('')
  const p = peer()
  const drop = () => { void fetch(url(code), { method: 'DELETE', keepalive: true }).catch(() => {}) }
  let src: EventSource | null = null
  const cancel = () => { src?.close(); p.pc.close(); removeEventListener('pagehide', drop); drop() }
  try {
    await call(`${url(code)}?print=silent`, { method: 'PUT', body: JSON.stringify({ offer: await describe(p.pc, await p.pc.createOffer()) }) })
  } catch (e) { p.pc.close(); throw e }
  addEventListener('pagehide', drop)
  const ready = (async () => {
    const answer = await new Promise<string>((ok) => {
      src = new EventSource(url(code, '/answer'))
      src.addEventListener('put', (e) => { const d = (JSON.parse((e as MessageEvent<string>).data) as { data: unknown }).data; if (typeof d === 'string') ok(d) })
    })
    ;(src as EventSource | null)?.close()
    await p.pc.setRemoteDescription(JSON.parse(answer) as RTCSessionDescriptionInit)
    const link = linkOf(p, true)
    await opened(p.ev, 20_000)
    removeEventListener('pagehide', drop)
    drop()
    return link
  })()
  return { code, ready, cancel }
}

export async function joinRoom(code: string): Promise<Link> {
  if (!('RTCPeerConnection' in window)) throw new NetError('이 브라우저에서는 기기 연결을 쓸 수 없어요.')
  const room = (await call(url(code))) as { offer?: string; answer?: string } | null
  if (!room?.offer) throw new NetError('그런 방이 없어요. 코드를 다시 확인해 주세요.')
  if (room.answer) throw new NetError('이미 친구가 들어간 방이에요. 방을 새로 만들어 주세요.')
  const p = peer()
  try {
    await p.pc.setRemoteDescription(JSON.parse(room.offer) as RTCSessionDescriptionInit)
    const link = linkOf(p, false)
    await call(`${url(code, '/answer')}?print=silent`, { method: 'PUT', body: JSON.stringify(await describe(p.pc, await p.pc.createAnswer())) })
    await opened(p.ev, 20_000)
    return link
  } catch (e) { p.pc.close(); throw e }
}
