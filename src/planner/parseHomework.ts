import { dateKey, type ItemKind } from './store.ts'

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

const HEADING = /^[[【<〈《]([^\]】>〉》]+)[\]】>〉》]\s*[:：]?\s*/
const TIP = /^(?:💡|📌|🔔|⚠️?|❗️?|‼️?|⭐️?|★|☆|※)\s*/u
/** 줄 긋기, 또는 카톡에서 복사한 '----- 2027년 1월 1일 -----' */
const DIVIDER = /^[-–—=_─━*~\s]{3,}$|^-{3,}.*-{3,}$/
/** 카톡에서 여러 말풍선을 복사하면 앞에 붙는 '[이름] [오후 3:15]' */
const KAKAO_SENDER = /^\[[^\]]+\]\s*\[(?:오전|오후)\s*\d{1,2}:\d{2}\]\s*/
/** '3회 32-35p', '12~13쪽'처럼 어디를 할지 알려 주는 앞부분 */
const RANGE = /^(?:\d+\s*(?:회|과|단원|장)\s*)?(?:p\.?\s*)?\d+(?:\s*[-~,]\s*\d+)*\s*(?:p|쪽|페이지)\.?\s*/i
/** 서버 규칙이 받는 글자 수 */
const MAX_TEXT = 120

/**
 * 한 줄에 이어 쓴 숙제를 나눕니다. 괄호 안은 건드리지 않고,
 * '12, 13쪽'처럼 숫자가 이어지는 쉼표도 나누지 않습니다.
 */
function splitLine(line: string): string[] {
  const held: string[] = []
  const open = line.replace(/\([^)]*\)/g, (inside) => `\uE000${held.push(inside) - 1}\uE001`)
  const restore = (text: string) => text.replace(/\uE000(\d+)\uE001/g, (_, index) => held[Number(index)])

  const parts = open.split(/\s*[;；]\s*|\s+[/|]\s+|\s+그리고\s+|\s*(?=[①-⑳])|\s+(?=\d{1,2}\)\s*\D)/u)
  return parts.flatMap((part) => {
    const pieces: string[] = []
    for (const piece of part.split(/\s*[,，]\s*/)) {
      const previous = pieces.at(-1)
      const joinsPrevious = previous !== undefined
        && (/\d$/.test(previous) || /^[\d\s~-]+(?:쪽|페이지|번|과|단원|장|p)?$/i.test(piece))
      if (joinsPrevious) pieces[pieces.length - 1] = `${previous}, ${piece}`
      else pieces.push(piece)
    }
    // '22-23p 풀기+단어뜻'은 두 가지 일이므로 쪽수를 붙여 따로 체크하게 합니다.
    return pieces.flatMap((piece) => {
      const range = piece.match(RANGE)?.[0].trim()
      const [first, ...others] = piece.split(/\s*\+\s*(?=\D)/)
      return [first, ...others.map((other) => (range && !RANGE.test(other) ? `${range} ${other}` : other))]
    })
  }).map(restore)
}

/** 과목이나 학원/학교 이름뿐이라 숙제 내용이 없는 글 */
const isLabel = (text: string) => text.replace(LABELS, '').replace(FILLER, '') === ''

const tidy = (text: string) =>
  text.replace(BULLET, '').replace(/\s+/g, ' ').replace(/^[\s:：,.-]+|[\s:：,-]+$/g, '').slice(0, MAX_TEXT)

export type ParsedItem = { kind: ItemKind; text: string }

/**
 * 통째로 붙여 넣은 글을 교재 이름([ ]), 하나씩 체크할 내용, 선생님 안내(💡)로 나눕니다.
 * 마감일이 하나로 정해지지 않으면 due는 빈 값입니다.
 */
export function parseHomework(text: string, today: Date): { items: ParsedItem[]; due: string } {
  const lines = text.split(/\r?\n/).map((raw) => raw.replace(KAKAO_SENDER, '').trim())
  const dues = new Set(lines.map((line) => takeDue(line, today).due).filter(Boolean))
  // 마감일이 여러 개면 어느 내용의 마감인지 알 수 있게 글에 그대로 남깁니다.
  const single = dues.size === 1

  const items: ParsedItem[] = []
  let tip: ParsedItem | null = null
  for (const line of lines) {
    // 날짜만 있는 줄은 보통 알림장을 쓴 날이라 마감일로 보지 않습니다.
    if (!line || DIVIDER.test(line) || GREETING.test(line) || DATE_ONLY.test(line)) {
      tip = null
      continue
    }
    let body = (single ? takeDue(line, today).rest : line).trim()

    const startsTip = TIP.test(body)
    // 안내가 다음 줄로 이어지면 (빈 줄이나 새 항목이 나오기 전까지) 한 안내로 봅니다.
    if (startsTip || (tip && !BULLET.test(body) && !HEADING.test(body))) {
      const words = body.replace(TIP, '').replace(/\s+/g, ' ').trim()
      if (!words) continue
      if (!startsTip && tip && tip.text.length + words.length < MAX_TEXT) tip.text += ` ${words}`
      else {
        for (let at = 0; at < words.length; at += MAX_TEXT) {
          tip = { kind: 'tip', text: words.slice(at, at + MAX_TEXT) }
          items.push(tip)
        }
      }
      continue
    }
    tip = null
    if (isLabel(body)) continue

    const unbulleted = body.replace(BULLET, '')
    const heading = unbulleted.match(HEADING)
    if (heading) {
      // '[영어학원]'처럼 이미 고른 값뿐이면 교재 이름으로 보지 않습니다.
      if (!isLabel(heading[1])) items.push({ kind: 'heading', text: heading[1].trim().slice(0, MAX_TEXT) })
      body = unbulleted.slice(heading[0].length)
    } else {
      const label = unbulleted.match(/^([^:：\d]{1,15})[:：]\s*(?=\S)/)
      body = label && isLabel(label[1]) ? unbulleted.slice(label[0].length) : unbulleted
    }
    for (const piece of splitLine(body).map(tidy)) {
      if (piece && !isLabel(piece)) items.push({ kind: 'check', text: piece })
    }
  }
  return { items, due: single ? [...dues][0] : '' }
}
