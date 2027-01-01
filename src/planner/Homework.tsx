import { useState, type FormEvent } from 'react'
import {
  PLACES, checksOf, dateKey, left, newId, newItem, openHomework, removeHomework, saveHomework, type Changes, type Homework, type HomeworkItem, type ItemKind,
  type Plan,
} from './store.ts'
import { parseHomework } from './parseHomework.ts'

const SUBJECTS = ['국어', '수학', '영어', '과학', '사회']

const shortDate = (key: string) => `${Number(key.slice(5, 7))}월 ${Number(key.slice(8))}일`

function dueLabel(due: string, today: Date): string {
  const days = Math.round((new Date(`${due}T00:00:00`).getTime() - today.getTime()) / 86_400_000)
  if (days < 0) return `${-days}일 지났어요`
  if (days === 0) return '오늘까지'
  if (days === 1) return '내일까지'
  return `${days}일 남았어요`
}

export function HomeworkToday({ plan, today, watching, change }: {
  plan: Plan
  today: Date
  watching: boolean
  change: (changes: Changes) => void
}) {
  const key = dateKey(today)
  const list = openHomework(plan, today)
  if (list.length === 0) return null

  return (
    <section className="homework">
      <h2>숙제</h2>
      <ul>
        {list.map((homework) => {
          const remaining = left(homework)
          const late = remaining > 0 && homework.due < key
          return (
            <li key={homework.id}>
              <div className="heading">
                <h3>{PLACES[homework.place]} {homework.subject}</h3>
                <p className={late ? 'late' : 'count'}>
                  {remaining === 0 ? '다 했어요!' : `${shortDate(homework.due)} · ${dueLabel(homework.due, today)} · ${remaining}개 남음`}
                </p>
              </div>
              <ul>
                {homework.items.map((item) => item.kind !== 'check' ? (
                  <li key={item.id} className={item.kind}>
                    {item.kind === 'tip' ? <><span aria-hidden="true">💡</span>{item.text}</> : <h4>{item.text}</h4>}
                  </li>
                ) : (
                  <li key={item.id}>
                    <button type="button" aria-pressed={!!item.doneOn} disabled={watching}
                      onClick={() => change({ [`homeworkDone/${homework.id}/${item.id}`]: item.doneOn ? null : key })}>
                      <span className={item.doneOn ? 'tick on' : 'tick'} aria-hidden="true">{item.doneOn ? '✓' : ''}</span>
                      <span className="title">
                        {item.text}
                        {item.doneOn && (
                          <small>{shortDate(item.doneOn)}에 했어요{item.doneOn > homework.due ? ' (마감 지남)' : ''}</small>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          )
        })}
      </ul>
      <p className="hint">{watching ? '체크는 아이 기기에서만 할 수 있어요.' : '하나 끝낼 때마다 하나씩 눌러요.'}</p>
    </section>
  )
}

const ITEM_NAMES: Record<ItemKind, string> = { heading: '교재', check: '내용', tip: '안내' }

export function HomeworkForm({ editing, today, change, close }: {
  editing: Homework | null
  today: Date
  change: (changes: Changes) => void
  /** 저장하거나 취소한 뒤 */
  close: () => void
}) {
  const [place, setPlace] = useState(editing?.place ?? null)
  const [subject, setSubject] = useState(editing?.subject ?? '')
  const [custom, setCustom] = useState(editing !== null && !SUBJECTS.includes(editing.subject))
  const [text, setText] = useState('')
  const [items, setItems] = useState(editing?.items ?? [])
  const [due, setDue] = useState(editing?.due ?? '')
  const [message, setMessage] = useState('')

  const filled = items.map((item) => ({ ...item, text: item.text.trim() })).filter((item) => item.text)
  const checks = filled.filter((item) => item.kind === 'check').length
  const nameOf = (item: HomeworkItem) =>
    `${ITEM_NAMES[item.kind]} ${items.filter((i) => i.kind === item.kind).indexOf(item) + 1}`
  const chosen = place !== null && subject.trim() !== ''
  const ready = chosen && checks > 0 && due !== ''

  const split = () => {
    const parsed = parseHomework(text, today)
    setItems(parsed.items.map((item) => newItem(item.kind, item.text)))
    setDue(parsed.due || due)
    setMessage(parsed.items.some((item) => item.kind === 'check') ? '' : '숙제 내용을 찾지 못했어요. 내용을 조금 더 적어 주세요.')
  }

  const reset = () => {
    setPlace(null)
    setSubject('')
    setCustom(false)
    setText('')
    setItems([])
    setDue('')
    setMessage('')
    close()
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!ready) return
    change(saveHomework({ id: editing?.id ?? newId(), place, subject: subject.trim(), due, items: filled }, editing))
    reset()
  }

  return (
    <form onSubmit={submit}>
      <h2>{editing ? '숙제 고치기' : '어떤 숙제가 있어?'}</h2>
      <fieldset>
        <legend>어디 숙제예요?</legend>
        {(['academy', 'school'] as const).map((id) => (
          <button key={id} type="button" className="chip wide" aria-pressed={place === id} onClick={() => setPlace(id)}>{PLACES[id]}</button>
        ))}
      </fieldset>
      {place && (
        <fieldset>
          <legend>과목</legend>
          {SUBJECTS.map((name) => (
            <button key={name} type="button" className="chip subject" aria-pressed={!custom && subject === name}
              onClick={() => { setSubject(name); setCustom(false) }}>{name}</button>
          ))}
          <button type="button" className="chip subject" aria-pressed={custom}
            onClick={() => { if (!custom) { setSubject(''); setCustom(true) } }}>다른 과목</button>
          {custom && (
            <input aria-label="과목 이름" value={subject} maxLength={15} placeholder="예: 피아노"
              onChange={(e) => setSubject(e.target.value)} />
          )}
        </fieldset>
      )}
      {chosen && !editing && (
        <>
          <label>
            {PLACES[place]} {subject} 숙제를 한 번에 붙여 넣어요
            <textarea value={text} rows={5} placeholder={'예: 12~13쪽 풀기, 오답 고치기\n단원평가 준비\n금요일까지'}
              onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="actions">
            <button type="button" className={items.length > 0 ? '' : 'primary'} disabled={!text.trim()} onClick={split}>
              {items.length > 0 ? '다시 나누기' : '하나씩 나누기'}
            </button>
          </div>
          {message && <p className="hint" role="status">{message}</p>}
        </>
      )}
      {chosen && items.length > 0 && (
        <div className="split">
          <fieldset className="items">
            <legend>체크할 내용 {checks}개로 나눴어요</legend>
            {items.map((item) => (
              <div key={item.id} className={item.kind}>
                {item.kind === 'tip' && <span aria-hidden="true">💡</span>}
                <textarea aria-label={nameOf(item)} value={item.text} maxLength={120} rows={Math.max(1, Math.ceil(item.text.length / 20))}
                  placeholder={item.kind === 'check' ? '예: 익힘책 12~13쪽' : ITEM_NAMES[item.kind]}
                  onChange={(e) => setItems(items.map((i) => (i.id === item.id ? { ...i, text: e.target.value } : i)))} />
                {items.length > 1 && (
                  <button type="button" aria-label={`${nameOf(item)} 빼기`}
                    onClick={() => setItems(items.filter((i) => i.id !== item.id))}>빼기</button>
                )}
              </div>
            ))}
            <button type="button" onClick={() => setItems([...items, newItem('check')])}>+ 하나 더</button>
          </fieldset>
          <label>
            언제까지 해요?
            <input type="date" value={due} min={editing ? undefined : dateKey(today)} required
              onChange={(e) => setDue(e.target.value)} />
          </label>
          <div className="actions">
            <button type="submit" className="primary" disabled={!ready}>{editing ? '고친 내용 저장' : '숙제 넣기'}</button>
            <button type="button" onClick={reset}>취소</button>
          </div>
        </div>
      )}
    </form>
  )
}

export function HomeworkList({ plan, edit, change }: {
  plan: Plan
  edit: (homework: Homework) => void
  change: (changes: Changes) => void
}) {
  if (plan.homework.length === 0) return null
  return (
    <div className="homework-list">
      <h2>숙제</h2>
      <ul className="tasks">
        {plan.homework.map((homework) => {
          const name = `${PLACES[homework.place]} ${homework.subject}`
          const total = checksOf(homework).length
          const done = total - left(homework)
          return (
            <li key={homework.id}>
              <span className="title">
                {name}
                <small>{shortDate(homework.due)}까지 · {total}개 중 {done}개 했어요</small>
              </span>
              <button type="button" aria-label={`${name} 숙제 고치기`} onClick={() => edit(homework)}>고치기</button>
              <button type="button" aria-label={`${name} 숙제 빼기`} onClick={() => {
                if (window.confirm(`'${name}' 숙제와 체크한 기록을 지울까요?`)) change(removeHomework(homework))
              }}>빼기</button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
