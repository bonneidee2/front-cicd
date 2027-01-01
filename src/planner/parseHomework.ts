import { dateKey, type Place } from './store.ts'

/** 찾지 못한 칸은 비워 두고 화면에서 사람이 채웁니다. */
export type ParsedHomework = { place: Place | null; subject: string; due: string; items: string[] }

const SUBJECTS: [string, RegExp][] = [
  ['국어', /국어|받아쓰기|독서록|논술/],
  ['수학', /수학|수익힘|연산/],
  ['영어', /영어|영단어|파닉스/],
  ['과학', /과학/],
  ['사회', /사회/],
  ['한국사', /한국사/],
  ['한자', /한자/],
  ['피아노', /피아노/],
  ['미술', /미술/],
  ['음악', /음악/],
  ['코딩', /코딩/],
]
const DAYS = '일월화수목금토'
const WEEKDAY = '(?:\\s*\\(?[일월화수목금토](?:요일)?\\)?)?'
const DUE_END = '\\s*(?:까지|마감|제출)(?:\\s*(?:제출|마감))?'
const FILLER = /숙제|과제|알림장|오늘의?|입니다|이에요|예요|해\s*오세요|해\s*주세요|제출|[\s[\]()<>【】〈〉《》:：.,!~·*#-]/g
const GREETING = /^(?:안녕하세요|안녕하십니까|감사합니다|고맙습니다)/
const BULLET = /^\s*(?:[-–—*•·▪■□▶▷●○◦☐☑✓✔]+|\(?\d{1,2}[.)](?!\d)|[①-⑳])\s*/u

function subjectOf(text: string): string {
  let best = { name: '', at: Infinity }
  for (const [name, pattern] of SUBJECTS) {
    const at = text.search(pattern)
    if (at >= 0 && at < best.at) best = { name, at }
  }
  return best.name
}

function placeOf(text: string): Place | null {
  const academy = text.indexOf('학원')
  const school = text.indexOf('학교')
  if (academy < 0 && school < 0) return null
  return school < 0 || (academy >= 0 && academy < school) ? 'academy' : 'school'
}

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

const emptyOf = (text: string) => {
  // '독서록', '받아쓰기'처럼 과목을 짐작하게 하는 말은 그 자체로 숙제 내용입니다.
  const names = SUBJECTS.reduce((rest, [name]) => rest.replace(name, ''), text)
  return names.replace(/학원|학교/g, '').replace(FILLER, '') === ''
}

export function parseHomework(text: string, today: Date): ParsedHomework[] {
  type Found = { place: Place | null; subject: string; due: string; text: string }
  const found: Found[] = []
  /** '[수학학원]' 같은 제목 줄이 아래 줄들에 주는 값 */
  let title = { place: null as Place | null, subject: '', due: '' }
  const dues = new Set<string>()
  const places = new Set<Place>()

  for (const rawLine of text.split(/\r?\n/)) {
    const bare = rawLine.replace(BULLET, '').trim()
    if (!bare || GREETING.test(bare)) continue
    // 날짜만 있는 줄은 보통 알림장을 쓴 날이라 마감일로 보지 않습니다.
    if (/^\d{1,2}\s*(?:월\s*|[/.])\s*\d{1,2}일?\s*(?:\(?[일월화수목금토](?:요일)?\)?)?$/.test(bare)) continue

    const { due: lineDue, rest } = takeDue(bare, today)
    if (lineDue) dues.add(lineDue)
    const linePlace = placeOf(rest)
    if (linePlace) places.add(linePlace)

    if (emptyOf(rest)) {
      const subject = subjectOf(rest)
      // 마감일만 있는 줄은 앞뒤 숙제 모두의 마감일이므로 제목은 그대로 둡니다.
      if (subject || linePlace) title = { place: linePlace ?? title.place, subject, due: lineDue }
      else if (lineDue) title = { ...title, due: lineDue }
      continue
    }

    // '수학: 12쪽', '[영어학원] 단어 외우기'의 앞부분
    const label = rest.match(/^\s*(?:[[(【<]([^\])】>]{1,15})[\])】>]\s*[:：]?|([^:：\d]{1,15})[:：])\s*(?=\S)/)
    const labelText = label ? label[1] ?? label[2] : ''
    const labelled = label !== null && emptyOf(labelText)
    let subject = labelled ? subjectOf(labelText) : ''
    for (const piece of splitLine(labelled ? rest.slice(label[0].length) : rest)) {
      const content = piece.replace(BULLET, '').replace(/\s+/g, ' ').replace(/^[\s:：,.-]+|[\s:：,-]+$/g, '').trim()
      if (!content) continue
      // 한 줄 안에서는 앞에 나온 과목이 다음 과목이 나올 때까지 이어집니다.
      subject = subjectOf(content) || subject
      if (emptyOf(content)) continue
      found.push({
        place: linePlace ?? title.place,
        subject: subject || title.subject,
        due: lineDue || title.due,
        text: content.slice(0, 100),
      })
    }
  }

  const onlyDue = dues.size === 1 ? [...dues][0] : ''
  const onlyPlace = places.size === 1 ? [...places][0] : null
  const groups = new Map<string, ParsedHomework>()
  for (const item of found) {
    const place = item.place ?? onlyPlace
    const due = item.due || onlyDue
    const key = `${place}|${item.subject}|${due}`
    const group = groups.get(key) ?? { place, subject: item.subject, due, items: [] }
    group.items.push(item.text)
    groups.set(key, group)
  }
  return [...groups.values()]
}
