import { useEffect, useRef, useState } from 'react'
import { databaseUrl } from './config.ts'
import { applyChanges, type Board, type Changes, type Who } from './store.ts'

const KEY = 'our-promise-board-v2'
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CODE_LENGTH = 20

/** 'adult'는 엄마/아빠를 나누기 전에 연결한 기기입니다. */
export type Link = { code: string; who: Who | 'adult' }
type Saved = {
  /** 서버에서 마지막으로 받은 내용. 연결 전에는 이 기기의 내용입니다. */
  board: Board
  /** 아직 서버에 보내지 못한 변경 */
  pending: Changes
  link: Link | null
}

const canSync = databaseUrl !== ''
const boardUrl = (code: string) => `${databaseUrl}/families/${code}.json`

function load(): Saved {
  const empty: Saved = { board: {}, pending: {}, link: null }
  try {
    const saved = localStorage.getItem(KEY)
    return saved ? { ...empty, ...(JSON.parse(saved) as Partial<Saved>) } : empty
  } catch {
    return empty
  }
}

/** 이 코드를 아는 기기만 기록을 볼 수 있으므로 추측할 수 없게 만듭니다 (100비트). */
function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH))
  return Array.from(bytes, (byte) => CODE_LETTERS[byte % 32]).join('')
}

export const showCode = (code: string) => code.match(/.{1,4}/g)?.join('-') ?? code

/** 코드만 넣어도, 초대 링크나 메시지를 통째로 붙여 넣어도 찾아냅니다. */
export function readCode(text: string): string | null {
  const found = text.toUpperCase().match(/(?:^|[^A-Z0-9])((?:[A-HJ-NP-Z2-9]{4}[-\s]?){4}[A-HJ-NP-Z2-9]{4})(?![A-Z0-9])/)
  return found ? found[1].replace(/[-\s]/g, '') : null
}

/** 초대 링크(#join=코드)로 열었으면 코드를 꺼내고 주소에서는 지웁니다. */
export function takeInvite(): string {
  if (!location.hash.startsWith('#join=')) return ''
  const code = readCode(location.hash.slice('#join='.length))
  history.replaceState(null, '', location.pathname)
  return code ? showCode(code) : ''
}

async function request(url: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.status === 204 ? null : response.json()
}

export function useBoard() {
  const [state, setState] = useState(load)
  const [saved, setSaved] = useState(true)
  const [online, setOnline] = useState(false)
  const latest = useRef(state)
  const sending = useRef(false)

  const commit = (next: Saved) => {
    latest.current = next
    setState(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
      setSaved(true)
    } catch {
      setSaved(false)
    }
  }

  const flush = async () => {
    const { link, pending } = latest.current
    if (!link || sending.current || Object.keys(pending).length === 0) return
    sending.current = true
    let sent = false
    try {
      await request(`${boardUrl(link.code)}?print=silent`, { method: 'PATCH', body: JSON.stringify(pending) })
      sent = true
      const now = latest.current
      if (now.link?.code === link.code) {
        // 보내는 사이에 또 바뀐 항목은 남겨 두고 다음에 보냅니다.
        const rest = Object.entries(now.pending).filter(([path, value]) => pending[path] !== value)
        commit({ ...now, board: applyChanges(now.board, pending), pending: Object.fromEntries(rest) })
      }
    } catch (error) {
      console.warn('아직 보내지 못했습니다', error)
    } finally {
      sending.current = false
    }
    if (sent) void flush()
  }

  const code = state.link?.code
  useEffect(() => {
    if (!code || !canSync) return
    let source: EventSource | undefined

    const receive = (event: MessageEvent<string>, merge: boolean) => {
      const { path, data } = JSON.parse(event.data) as { path: string; data: unknown }
      const changes = merge
        ? Object.fromEntries(Object.entries(data as Changes).map(([key, value]) => [`${path}/${key}`, value]))
        : { [path]: data }
      const now = latest.current
      if (now.link?.code !== code) return
      commit({ ...now, board: applyChanges(now.board, changes) ?? {} })
      setOnline(true)
    }
    const connect = () => {
      source?.close()
      source = new EventSource(boardUrl(code))
      source.addEventListener('put', (event) => receive(event, false))
      source.addEventListener('patch', (event) => receive(event, true))
      source.onerror = () => setOnline(false)
      void flush()
    }
    // 화면을 다시 켜면 연결이 끊겨 있을 수 있어 새로 잇고 전체 내용을 다시 받습니다.
    const wake = () => document.visibilityState === 'visible' && connect()
    const timer = setInterval(() => {
      if (source?.readyState === EventSource.CLOSED) connect()
      else void flush()
    }, 10_000)

    connect()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', connect)
    return () => {
      clearInterval(timer)
      source?.close()
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', connect)
    }
    // flush와 commit은 ref만 읽으므로 코드가 바뀔 때만 다시 연결하면 됩니다.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [code])

  const change = (changes: Changes) => {
    const now = latest.current
    if (!now.link) return commit({ ...now, board: applyChanges(now.board, changes) })
    commit({ ...now, pending: { ...now.pending, ...changes } })
    void flush()
  }

  /** 이 기기의 계획을 올리고 새 가족 코드를 만듭니다. */
  const create = async (who: Who) => {
    const fresh = newCode()
    const { board } = latest.current
    const first: Board = { ...board, rev: board.rev ?? 'start' }
    await request(`${boardUrl(fresh)}?print=silent`, { method: 'PUT', body: JSON.stringify(first) })
    // 올리는 사이에 이 기기에서 바뀐 것이 없도록 연결 화면은 그동안 잠깁니다.
    commit({ board: first, pending: {}, link: { code: fresh, who } })
  }

  /** 다른 기기의 계획으로 바꿉니다. 없는 코드면 false. */
  const join = async (joined: string, who: Who): Promise<boolean> => {
    const board = (await request(boardUrl(joined))) as Board | null
    if (!board) return false
    commit({ board, pending: {}, link: { code: joined, who } })
    return true
  }

  const setWho = (who: Who) => {
    const now = latest.current
    if (now.link) commit({ ...now, link: { ...now.link, who } })
  }

  /** 이 기기만 연결을 끊습니다. 지금까지의 내용은 이 기기에 남습니다. */
  const leave = () => {
    const now = latest.current
    commit({ board: applyChanges(now.board, now.pending), pending: {}, link: null })
    setOnline(false)
  }

  return {
    board: applyChanges(state.board, state.pending),
    link: state.link,
    waiting: state.link !== null && (!online || Object.keys(state.pending).length > 0),
    saved,
    canSync,
    change,
    create,
    join,
    setWho,
    leave,
  }
}

export type Sync = ReturnType<typeof useBoard>
