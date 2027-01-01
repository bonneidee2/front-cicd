export type Task = { id: string; icon: string; title: string; days: number[] }

export type Plan = {
  childName: string
  tasks: Task[]
  /** 둘 다 찍어야 약속이 시작됩니다. 계획을 고치면 둘 다 지워집니다. */
  stamps: { child: boolean; adult: boolean }
  /** 날짜(YYYY-MM-DD)별로 아이가 확인한 할 일 */
  done: Record<string, string[]>
}

const KEY = 'our-promise-board-v1'

export const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토']
/** 월요일부터 보여 줍니다. 숫자는 Date#getDay 값입니다. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0]

export const emptyPlan: Plan = {
  childName: '',
  tasks: [],
  stamps: { child: false, adult: false },
  done: {},
}

export function loadPlan(): Plan {
  try {
    const saved = localStorage.getItem(KEY)
    return saved ? { ...emptyPlan, ...(JSON.parse(saved) as Partial<Plan>) } : emptyPlan
  } catch {
    return emptyPlan
  }
}

/** 저장 공간이 막혀 있으면 false를 돌려줍니다. */
export function savePlan(plan: Plan): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(plan))
    return true
  } catch {
    return false
  }
}

export function dateKey(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

export function weekOf(date: Date): Date[] {
  const monday = date.getDate() - ((date.getDay() + 6) % 7)
  return WEEK.map((_, i) => new Date(date.getFullYear(), date.getMonth(), monday + i))
}
