export type Task = { id: string; icon: string; title: string; days: number[] }
export type Who = 'child' | 'adult'

/** 서버에 저장되는 모양 그대로입니다. 비어 있는 가지는 서버에서 사라지므로 모두 선택 항목입니다. */
export type Board = {
  childName?: string
  /** 할 일이 바뀔 때마다 새로 만드는 표시. 도장은 찍을 때의 rev를 기억합니다. */
  rev?: string
  stamps?: Partial<Record<Who, string>>
  tasks?: Record<string, { icon: string; title: string; days: string }>
  /** 날짜(YYYY-MM-DD)별로 아이가 확인한 할 일 */
  done?: Record<string, Record<string, true>>
}

/** '/'로 이은 경로별 새 값. null은 삭제입니다. */
export type Changes = Record<string, unknown>

/** 화면에서 쓰는 모양 */
export type Plan = {
  childName: string
  rev: string
  tasks: Task[]
  /** 지금 계획에 찍힌 도장만 true. 계획이 바뀌면 이전 도장은 저절로 무효가 됩니다. */
  stamps: Record<Who, boolean>
  done: Record<string, string[]>
}

export const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토']
/** 월요일부터 보여 줍니다. 숫자는 Date#getDay 값입니다. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0]

type Tree = Record<string, unknown>
const isTree = (value: unknown): value is Tree => typeof value === 'object' && value !== null

function setPath(tree: unknown, path: string[], value: unknown): unknown {
  if (path.length === 0) return value
  const [head, ...rest] = path
  const copy: Tree = isTree(tree) ? { ...tree } : {}
  const next = setPath(copy[head], rest, value)
  if (next === null || next === undefined || (isTree(next) && Object.keys(next).length === 0)) delete copy[head]
  else copy[head] = next
  return copy
}

export function applyChanges(board: Board, changes: Changes): Board {
  return Object.entries(changes).reduce<unknown>(
    (tree, [path, value]) => setPath(tree, path.split('/').filter(Boolean), value),
    board,
  ) as Board
}

export function toPlan(board: Board): Plan {
  const rev = board.rev ?? ''
  const stamped = (who: Who) => rev !== '' && board.stamps?.[who] === rev
  return {
    childName: board.childName ?? '',
    rev,
    // id가 만든 시각으로 시작하므로 이름순이 곧 만든 순서입니다.
    tasks: Object.entries(board.tasks ?? {})
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([id, task]) => ({ id, icon: task.icon, title: task.title, days: [...task.days].map(Number) })),
    stamps: { child: stamped('child'), adult: stamped('adult') },
    done: Object.fromEntries(Object.entries(board.done ?? {}).map(([day, ids]) => [day, Object.keys(ids)])),
  }
}

export const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`

export const saveTask = ({ id, icon, title, days }: Task): Changes => ({
  [`tasks/${id}`]: { icon, title, days: days.join('') },
  rev: newId(),
})
export const removeTask = (id: string): Changes => ({ [`tasks/${id}`]: null, rev: newId() })

export function dateKey(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

export function weekOf(date: Date): Date[] {
  const monday = date.getDate() - ((date.getDay() + 6) % 7)
  return WEEK.map((_, i) => new Date(date.getFullYear(), date.getMonth(), monday + i))
}
