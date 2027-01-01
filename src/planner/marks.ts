import type { Homework } from './store.ts'

/** 형광펜 세 가지 색을 차례로 씁니다 (planner.css의 mark-0~2). */
export const markClass = (index: number) => `mark-${index % 3}`

/** 숙제 내용 id → 형광펜 색. 교재나 숙제가 바뀔 때마다 다음 색으로 넘어갑니다. */
export function homeworkMarks(list: Homework[]): Map<string, string> {
  const marks = new Map<string, string>()
  let index = -1
  for (const { items } of list) {
    items.forEach((item, position) => {
      if (position === 0 || item.kind === 'heading') index += 1
      marks.set(item.id, markClass(index))
    })
  }
  return marks
}
