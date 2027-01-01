import { dateKey } from './store.ts'

const LABELS = /국어|수학|영어|과학|사회|한국사|한자|피아노|미술|음악|코딩|학원|학교/g
const DAYS = '일월화수목금토'
const WEEKDAY = '(?:\\s*\\(?[일월화수목금토](?:요일)?\\)?)?'
const DUE_END = '\\s*(?:까지|마감|제출)(?:\\s*(?:제출|마감))?'
const FILLER = /숙제|과제|알림장|오늘의?|입니다|이에요|예요|해\s*오세요|해\s*주세요|제출|[\s[\]()<>【】〈〉《》:：.,!~·*#-]/g
const GREETING = /^(?:안녕하세요|안녕하십니까|감사합니다|고맙습니다)/
const BULLET = /^\s*(?:[-–—*•·▪■□▶▷●○◦☐☑✓✔]+|\(?\d{1,2}[.)](?!\d)|[①-⑳])\s*/u
const DATE_ONLY = /^\d{1,2}\s*(?:월\s*|[/.])\s*\d{1,2}일?\s*(?:\(?[일월화수목금토](?:요일)?\)?)?$/

function monthDay(month: number, day: number, today: Date): string {
  const date = new Date(today.getFullYear(), month - 1, day)
  if (date.getMonth() !== month - 1 || date.getDate() !== day) return ''
  // 12월에 적힌 '1월 5일까지'는 내년입니다.
  if (today.getTime() - date.getTime() > 180 * 86_400_000) date.setFullYear(date.getFullYear() + 1)
  return dateKey(date)
}

/** '까지', '마감', '제출'이 붙은 날짜만 마감일로 봅니다. */
function takeDue(text: string, today: Date): { due: string; rest: string } {
  const after = (days: number) =>
    dateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + days))
  const readers: [RegExp, (match: RegExpMatchArray) => string][] = [
    [new RegExp(`(\\d{1,2})\\s*(?:월\\s*|[/.])(\\d{1,2})일?${WEEKDAY}${DUE_END}`), (m) => monthDay(+m[1], +m[2], today)],
    [new RegExp(`(오늘|내일|모레)${DUE_END}`), (m) => after(['오늘', '내일', '모레'].indexOf(m[1]))],
    [new RegExp(`(다음\\s*주\\s*)?(?:이번\\s*주\\s*)?([${DAYS}])요일${DUE_END}`), (m) => {
      const day = DAYS.indexOf(m[2])
      const toMonday = 7 - ((today.getDay() + 6) % 7)
      return after(m[1] ? toMonday + ((day + 6) % 7) : (day - today.getDay() + 7) % 7)
    }],
  ]
  for (const [pattern, read] of readers) {
    const match = text.match(pattern)
    const due = match ? read(match) : ''
    if (match && due) return { due, rest: text.replace(match[0], ' ').replace(/\(\s*\)|\[\s*\]/g, ' ') }
  }
  return { due: '', rest: text }
}

/** 한 줄에 이어 쓴 숙제를 나눕니다. '12, 13쪽'처럼 숫자가 이어지는 쉼표는 나누지 않습니다. */
function splitLine(line: string): string[] {
  const parts = line.split(/\s*[;；]\s*|\s+[/|]\s+|\s+그리고\s+|\s*(?=[①-⑳])|\s+(?=\d{1,2}\)\s*\D)/u)
  return parts.flatMap((part) => {
    const pieces: string[] = []
    for (const piece of part.split(/\s*[,，]\s*/)) {
      const previous = pieces.at(-1)
      const joinsPrevious = previous !== undefined
        && (/\d$/.test(previous) || /^[\d\s~-]+(?:쪽|페이지|번|과|단원|장|p)?$/i.test(piece))
      if (joinsPrevious) pieces[pieces.length - 1] = `${previous}, ${piece}`
      else pieces.push(piece)
    }
    return pieces
  })
}

/** 과목이나 학원/학교 이름뿐이라 숙제 내용이 없는 글 */
const isLabel = (text: string) => text.replace(LABELS, '').replace(FILLER, '') === ''

/** 통째로 붙여 넣은 글을 하나씩 체크할 내용으로 나눕니다. 마감일이 하나로 정해지지 않으면 due는 빈 값입니다. */
export function parseHomework(text: string, today: Date): { items: string[]; due: string } {
  const lines = text.split(/\r?\n/)
    .map((line) => line.replace(BULLET, '').trim())
    // 날짜만 있는 줄은 보통 알림장을 쓴 날이라 마감일로 보지 않습니다.
    .filter((line) => line && !GREETING.test(line) && !DATE_ONLY.test(line))
    .map((line) => ({ line, ...takeDue(line, today) }))

  const dues = new Set(lines.map(({ due }) => due).filter(Boolean))
  // 마감일이 여러 개면 어느 내용의 마감인지 알 수 있게 글에 그대로 남깁니다.
  const single = dues.size === 1

  const items = lines.flatMap(({ line, rest }) => {
    if (isLabel(rest)) return []
    const body = single ? rest : line
    // '[영어학원] 단어 외우기', '수학: 12쪽'의 앞부분은 이미 고른 값이라 뺍니다.
    const label = body.match(/^\s*(?:[[(【<]([^\])】>]{1,15})[\])】>]\s*[:：]?|([^:：\d]{1,15})[:：])\s*(?=\S)/)
    const content = label && isLabel(label[1] ?? label[2]) ? body.slice(label[0].length) : body
    return splitLine(content)
      .map((piece) => piece.replace(BULLET, '').replace(/\s+/g, ' ').replace(/^[\s:：,.-]+|[\s:：,-]+$/g, '').slice(0, 100))
      .filter((piece) => piece && !isLabel(piece))
  })
  return { items, due: single ? [...dues][0] : '' }
}
