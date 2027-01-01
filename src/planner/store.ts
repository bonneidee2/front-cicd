export type Task = { id: string; icon: string; title: string; days: number[] }
export type Who = 'child' | 'mom' | 'dad'

export const WHO_NAMES: Record<Who, string> = { child: '아이', mom: '엄마', dad: '아빠' }
export const PARENTS = ['mom', 'dad'] as const

export type Place = 'academy' | 'school'
export const PLACES: Record<Place, string> = { academy: '학원', school: '학교' }

/** 체크할 내용, 교재 이름, 선생님 안내 */
export type ItemKind = 'check' | 'heading' | 'tip'
/** doneOn은 아이가 체크한 날짜(YYYY-MM-DD)입니다. */
export type HomeworkItem = { id: string; kind: ItemKind; text: string; doneOn?: string }
export type Homework = { id: string; place: Place; subject: string; due: string; items: HomeworkItem[] }

/** 서버에 저장되는 모양 그대로입니다. 비어 있는 가지는 서버에서 사라지므로 모두 선택 항목입니다. */
export type Board = {
  childName?: string
  /** 할 일이 바뀔 때마다 새로 만드는 표시. 도장은 찍을 때의 rev를 기억합니다. */
  rev?: string
  stamps?: {
    child?: string
    /** 'rev:mom', 'rev:dad', 'rev:mom+dad'. 엄마/아빠를 나누기 전에 찍은 도장은 rev만 있습니다. */
    adult?: string
  }
  tasks?: Record<string, { icon: string; title: string; days: string }>
  /** 날짜(YYYY-MM-DD)별로 아이가 확인한 할 일 */
  done?: Record<string, Record<string, true>>
  homework?: Record<string, { place: Place; subject: string; due: string; items: Record<string, string> }>
  /** 숙제 id → 내용 id → 체크한 날짜. 숙제를 고쳐도 체크가 덮이지 않도록 따로 둡니다. */
  homeworkDone?: Record<string, Record<string, string>>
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
  /** 아이와, 엄마나 아빠 중 한 명 이상이 찍었으면 true */
  promised: boolean
  done: Record<string, string[]>
  /** 마감이 빠른 순서 */
  homework: Homework[]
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

// 교재 이름과 안내도 순서를 지키도록 내용과 한 목록에 두고, 종류는 id 끝에 적습니다.
const KIND_ENDINGS: Record<ItemKind, string> = { check: '', heading: '-heading', tip: '-tip' }
const kindOf = (id: string): ItemKind =>
  id.endsWith(KIND_ENDINGS.heading) ? 'heading' : id.endsWith(KIND_ENDINGS.tip) ? 'tip' : 'check'
export const newItem = (kind: ItemKind, text = ''): HomeworkItem => ({ id: newId() + KIND_ENDINGS[kind], kind, text })

export function toPlan(board: Board): Plan {
  const rev = board.rev ?? ''
  const child = rev !== '' && board.stamps?.child === rev
  const [adultRev, adults = ''] = (board.stamps?.adult ?? '').split(':')
  const adult = rev !== '' && adultRev === rev
  const names = adults.split('+')
  const tasks = Object.keys(board.tasks ?? {})
  return {
    childName: board.childName ?? '',
    rev,
    // id가 만든 시각으로 시작하므로 이름순이 곧 만든 순서입니다.
    tasks: Object.entries(board.tasks ?? {})
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([id, task]) => ({ id, icon: task.icon, title: task.title, days: [...task.days].map(Number) })),
    stamps: { child, mom: adult && names.includes('mom'), dad: adult && names.includes('dad') },
    promised: tasks.length > 0 && child && adult,
    done: Object.fromEntries(Object.entries(board.done ?? {}).map(([day, ids]) => [day, Object.keys(ids)])),
    homework: Object.entries(board.homework ?? {})
      .map(([id, { place, subject, due, items }]) => ({
        id, place, subject, due,
        items: Object.entries(items)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([item, text]) => ({ id: item, kind: kindOf(item), text, doneOn: board.homeworkDone?.[id]?.[item] })),
      }))
      .sort((a, b) => (a.due + a.id < b.due + b.id ? -1 : 1)),
  }
}

let made = 0
/** 이름순이 만든 순서가 되도록, 같은 순간에 여러 개를 만들어도 번호가 이어집니다. */
export const newId = () =>
  `${Date.now()}-${String(made++ % 10_000).padStart(4, '0')}-${Math.random().toString(36).slice(2, 10)}`

export const saveTask = ({ id, icon, title, days }: Task): Changes => ({
  [`tasks/${id}`]: { icon, title, days: days.join('') },
  rev: newId(),
})
export const removeTask = (id: string): Changes => ({ [`tasks/${id}`]: null, rev: newId() })

// 상위 경로(homeworkDone/숙제)를 통째로 지우면 대기 중인 하위 체크와 충돌해 서버가 거절하므로 하나씩 지웁니다.
const clearChecks = (id: string, items: HomeworkItem[]): Changes =>
  Object.fromEntries(items.map((item) => [`homeworkDone/${id}/${item.id}`, null]))

export function saveHomework({ id, place, subject, due, items }: Homework, before: Homework | null): Changes {
  const removed = before?.items.filter((old) => !items.some((item) => item.id === old.id)) ?? []
  return {
    ...clearChecks(id, removed),
    [`homework/${id}`]: { place, subject, due, items: Object.fromEntries(items.map((item) => [item.id, item.text])) },
  }
}
export const removeHomework = ({ id, items }: Homework): Changes => ({
  ...clearChecks(id, items),
  [`homework/${id}`]: null,
})

export function toggleStamp(plan: Plan, who: Who): Changes {
  if (who === 'child') return { 'stamps/child': plan.stamps.child ? null : plan.rev }
  const names = PARENTS.filter((parent) => plan.stamps[parent] !== (parent === who))
  return { 'stamps/adult': names.length > 0 ? `${plan.rev}:${names.join('+')}` : null }
}

export function dateKey(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

/** 오늘부터 마감일까지 남은 날. 지났으면 음수입니다. */
export const daysLeft = (due: string, today: Date) =>
  Math.round((new Date(`${due}T00:00:00`).getTime() - today.getTime()) / 86_400_000)

export function weekOf(date: Date): Date[] {
  const monday = date.getDate() - ((date.getDay() + 6) % 7)
  return WEEK.map((_, i) => new Date(date.getFullYear(), date.getMonth(), monday + i))
}

export const checksOf = (homework: Homework) => homework.items.filter((item) => item.kind === 'check')

/** 아직 체크하지 않은 내용 수 */
export const left = (homework: Homework) => checksOf(homework).filter((item) => !item.doneOn).length

/** 남은 숙제는 마감이 지나도 계속 보이고, 다 한 숙제는 마감일이나 끝낸 날까지만 보입니다. */
export function openHomework(plan: Plan, today: Date): Homework[] {
  const key = dateKey(today)
  return plan.homework.filter((homework) =>
    left(homework) > 0 || homework.due >= key || homework.items.some((item) => item.doneOn === key))
}
