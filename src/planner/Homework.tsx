import { useState, type FormEvent } from 'react'
import {
  PLACES, dateKey, left, newId, openHomework, removeHomework, saveHomework, type Changes, type Homework, type HomeworkItem, type Place,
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
                  {remaining === 0 ? '다 했어요!' : `${shortDate(homework.due)} · ${dueLabel(homework.due, today)}`}
                </p>
              </div>
              <ul>
                {homework.items.map((item) => (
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

type Draft = Omit<Homework, 'place'> & { place: Place | null }

const newItem = (text = ''): HomeworkItem => ({ id: newId(), text })
const newDraft = (): Draft => ({ id: newId(), place: null, subject: '', due: '', items: [newItem()] })

/** 빈 내용은 빼고, 빠진 칸이 있으면 null */
function finished(draft: Draft): Homework | null {
  const items = draft.items.map((item) => ({ ...item, text: item.text.trim() })).filter((item) => item.text)
  const subject = draft.subject.trim()
  if (!draft.place || !subject || !draft.due || items.length === 0) return null
  return { ...draft, place: draft.place, subject, items }
}

export function HomeworkForm({ editing, today, change, close }: {
  editing: Homework | null
  today: Date
  change: (changes: Changes) => void
  /** 저장하거나 취소한 뒤 */
  close: () => void
}) {
  const [text, setText] = useState('')
  const [drafts, setDrafts] = useState<Draft[]>(editing ? [editing] : [])
  const [message, setMessage] = useState('')

  const ready = drafts.map(finished).filter((homework) => homework !== null)
  const complete = drafts.length > 0 && ready.length === drafts.length

  const split = () => {
    const parsed = parseHomework(text, today)
    setDrafts(parsed.map((homework) => ({ ...homework, id: newId(), items: homework.items.map((item) => newItem(item)) })))
    setMessage(parsed.length > 0 ? '' : '숙제 내용을 찾지 못했어요. 내용을 조금 더 적어 주세요.')
  }

  const edit = (id: string, next: Partial<Draft>) =>
    setDrafts(drafts.map((draft) => {
      if (draft.id === id) return { ...draft, ...next }
      // 학원/학교와 마감일은 보통 같으므로 아직 빈 다른 숙제에도 채워 줍니다.
      return { ...draft, place: draft.place ?? next.place ?? null, due: draft.due || next.due || '' }
    }))

  const reset = () => {
    setText('')
    setDrafts([])
    setMessage('')
    close()
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!complete) return
    change(Object.assign({}, ...ready.map((homework) => saveHomework(homework, editing))))
    reset()
  }

  return (
    <form onSubmit={submit}>
      <h2>{editing ? '숙제 고치기' : '어떤 숙제가 있어?'}</h2>
      {!editing && (
        <>
          <label>
            숙제를 한 번에 붙여 넣어요
            <textarea value={text} rows={5} placeholder={'예: [수학학원] 금요일까지\n12~13쪽 풀기, 오답 고치기\n영어: 단어 20개 외우기'}
              onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="actions">
            <button type="button" className={drafts.length > 0 ? '' : 'primary'} disabled={!text.trim()} onClick={split}>
              {drafts.length > 0 ? '다시 나누기' : '나눠 보기'}
            </button>
            {drafts.length === 0 && <button type="button" onClick={() => setDrafts([newDraft()])}>직접 쓰기</button>}
          </div>
          {message && <p className="hint" role="status">{message}</p>}
          {drafts.length > 0 && text.trim() && <p className="hint">맞게 나눴는지 보고, 빈 곳을 채워 주세요.</p>}
        </>
      )}
      {drafts.map((draft, index) => (
        <HomeworkFields key={draft.id} draft={draft} today={editing ? null : today}
          name={drafts.length > 1 ? `숙제 ${index + 1}` : '숙제'}
          edit={(next) => edit(draft.id, next)}
          remove={editing ? null : () => setDrafts(drafts.filter((other) => other.id !== draft.id))} />
      ))}
      {drafts.length > 0 && (
        <div className="actions">
          <button type="submit" className="primary" disabled={!complete}>
            {editing ? '고친 내용 저장' : drafts.length > 1 ? `숙제 ${drafts.length}개 넣기` : '숙제 넣기'}
          </button>
          <button type="button" onClick={reset}>취소</button>
        </div>
      )}
    </form>
  )
}

function HomeworkFields({ draft, today, name, edit, remove }: {
  draft: Draft
  /** 새 숙제면 오늘 이전 마감일을 막습니다. */
  today: Date | null
  name: string
  edit: (next: Partial<Draft>) => void
  remove: (() => void) | null
}) {
  const [custom, setCustom] = useState(draft.subject !== '' && !SUBJECTS.includes(draft.subject))
  const { items } = draft

  return (
    <div className="draft" role="group" aria-label={name}>
      <div className="heading">
        <h3>{name}</h3>
        {remove && <button type="button" aria-label={`${name} 빼기`} onClick={remove}>빼기</button>}
      </div>
      <fieldset>
        <legend>어디 숙제예요?</legend>
        {(['academy', 'school'] as const).map((id) => (
          <button key={id} type="button" className="chip wide" aria-pressed={draft.place === id} onClick={() => edit({ place: id })}>{PLACES[id]}</button>
        ))}
      </fieldset>
      <fieldset>
        <legend>과목</legend>
        {SUBJECTS.map((subject) => (
          <button key={subject} type="button" className="chip subject" aria-pressed={!custom && draft.subject === subject}
            onClick={() => { edit({ subject }); setCustom(false) }}>{subject}</button>
        ))}
        <button type="button" className="chip subject" aria-pressed={custom}
          onClick={() => { if (!custom) { edit({ subject: '' }); setCustom(true) } }}>다른 과목</button>
        {custom && (
          <input aria-label="과목 이름" value={draft.subject} maxLength={15} placeholder="예: 피아노"
            onChange={(e) => edit({ subject: e.target.value })} />
        )}
      </fieldset>
      <fieldset className="items">
        <legend>내용 (하나씩 따로 체크해요)</legend>
        {items.map((item, index) => (
          <div key={item.id}>
            <input aria-label={`내용 ${index + 1}`} value={item.text} maxLength={100} placeholder="예: 익힘책 12~13쪽"
              onChange={(e) => edit({ items: items.map((i) => (i.id === item.id ? { ...i, text: e.target.value } : i)) })} />
            {items.length > 1 && (
              <button type="button" aria-label={`내용 ${index + 1} 빼기`}
                onClick={() => edit({ items: items.filter((i) => i.id !== item.id) })}>빼기</button>
            )}
          </div>
        ))}
        <button type="button" onClick={() => edit({ items: [...items, newItem()] })}>+ 하나 더</button>
      </fieldset>
      <label>
        언제까지 해요?
        <input type="date" value={draft.due} min={today ? dateKey(today) : undefined} required
          onChange={(e) => edit({ due: e.target.value })} />
      </label>
    </div>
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
          const done = homework.items.length - left(homework)
          return (
            <li key={homework.id}>
              <span className="title">
                {name}
                <small>{shortDate(homework.due)}까지 · {homework.items.length}개 중 {done}개 했어요</small>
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
