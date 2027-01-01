import { useEffect, useState, type FormEvent } from 'react'
import { DAY_NAMES, WEEK, dateKey, loadPlan, savePlan, weekOf, type Plan, type Task } from './store.ts'

type Tab = 'today' | 'plan' | 'week'

const IDEAS = [
  { icon: '📚', title: '책 읽기' },
  { icon: '✏️', title: '숙제하기' },
  { icon: '🎒', title: '가방 챙기기' },
  { icon: '🧸', title: '장난감 정리' },
  { icon: '🪥', title: '이 닦기' },
  { icon: '🏃', title: '밖에서 놀기' },
]
const ICONS = [...IDEAS.map((idea) => idea.icon), '🎹', '🎨', '🛏️', '🥕', '🐶', '⭐']

/** 자정이 지나거나 앱을 다시 열면 오늘 날짜를 새로 맞춥니다. */
function useToday() {
  const [key, setKey] = useState(() => dateKey(new Date()))
  useEffect(() => {
    const refresh = () => setKey(dateKey(new Date()))
    const timer = setInterval(refresh, 30_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return new Date(`${key}T00:00:00`)
}

export default function Planner() {
  const [plan, setPlan] = useState(loadPlan)
  const [saved, setSaved] = useState(true)
  const today = useToday()
  const promised = plan.tasks.length > 0 && plan.stamps.child && plan.stamps.adult
  const [tab, setTab] = useState<Tab>(promised ? 'today' : 'plan')

  const update = (next: Plan) => {
    setPlan(next)
    setSaved(savePlan(next))
  }

  return (
    <div className="board">
      <header>
        <p className="date">
          {today.getMonth() + 1}월 {today.getDate()}일 {DAY_NAMES[today.getDay()]}요일
        </p>
        <h1>{plan.childName ? `${plan.childName}의 약속판` : '우리 약속판'}</h1>
      </header>
      <nav aria-label="화면">
        {([['today', '오늘'], ['plan', '같이 계획'], ['week', '이번 주']] as const).map(([id, label]) => (
          <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
      <main>
        {!saved && (
          <p className="warning" role="alert">
            이 브라우저에 저장할 수 없어요. 사생활 보호 모드를 끄고 다시 열어 주세요.
          </p>
        )}
        {tab === 'today' && (
          <Today plan={plan} today={today} promised={promised} update={update} openPlan={() => setTab('plan')} />
        )}
        {tab === 'plan' && <Together plan={plan} promised={promised} update={update} start={() => setTab('today')} />}
        {tab === 'week' && <Week plan={plan} today={today} />}
      </main>
    </div>
  )
}

function Today({ plan, today, promised, update, openPlan }: {
  plan: Plan
  today: Date
  promised: boolean
  update: (plan: Plan) => void
  openPlan: () => void
}) {
  if (!promised) {
    return (
      <section className="empty">
        <h2>아직 약속 전이에요</h2>
        <p>할 일을 같이 정하고 둘 다 도장을 찍으면 여기에 나타나요.</p>
        <button type="button" className="primary" onClick={openPlan}>같이 계획하기</button>
      </section>
    )
  }

  const key = dateKey(today)
  const done = plan.done[key] ?? []
  const tasks = plan.tasks.filter((task) => task.days.includes(today.getDay()))
  const count = tasks.filter((task) => done.includes(task.id)).length

  if (tasks.length === 0) {
    return (
      <section className="empty">
        <h2>오늘은 쉬는 날</h2>
        <p>오늘 하기로 약속한 일이 없어요.</p>
      </section>
    )
  }

  const toggle = (id: string) =>
    update({
      ...plan,
      done: { ...plan.done, [key]: done.includes(id) ? done.filter((d) => d !== id) : [...done, id] },
    })

  return (
    <section>
      <div className="heading">
        <h2>{count === tasks.length ? '오늘 약속을 다 지켰어요!' : '다 했으면 눌러서 도장 쾅!'}</h2>
        <p className="count" aria-live="polite">{tasks.length}개 중 {count}개</p>
      </div>
      <ul className="today">
        {tasks.map((task) => {
          const checked = done.includes(task.id)
          return (
            <li key={task.id}>
              <button type="button" aria-pressed={checked} onClick={() => toggle(task.id)}>
                <span className="icon" aria-hidden="true">{task.icon}</span>
                <span className="title">{task.title}</span>
                <span className={checked ? 'seal on' : 'seal'} aria-hidden="true">{checked ? '했어요' : ''}</span>
              </button>
            </li>
          )
        })}
      </ul>
      {count > 0 && <p className="hint">잘못 눌렀으면 한 번 더 눌러요.</p>}
    </section>
  )
}

const blank = { icon: '⭐', title: '', days: WEEK }

function Together({ plan, promised, update, start }: {
  plan: Plan
  promised: boolean
  update: (plan: Plan) => void
  start: () => void
}) {
  const [draft, setDraft] = useState<Omit<Task, 'id'>>(blank)
  const [editing, setEditing] = useState<string | null>(null)

  const changeTasks = (tasks: Task[]) => update({ ...plan, tasks, stamps: { child: false, adult: false } })
  const reset = () => {
    setDraft(blank)
    setEditing(null)
  }
  const ready = draft.title.trim() !== '' && draft.days.length > 0

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!ready) return
    const task = { ...draft, title: draft.title.trim() }
    changeTasks(
      editing
        ? plan.tasks.map((t) => (t.id === editing ? { ...task, id: t.id } : t))
        : [...plan.tasks, { ...task, id: `${Date.now()}-${Math.random().toString(36).slice(2)}` }],
    )
    reset()
  }

  const remove = (task: Task) => {
    if (!window.confirm(`'${task.title}'을(를) 계획에서 뺄까요?`)) return
    changeTasks(plan.tasks.filter((t) => t.id !== task.id))
    if (editing === task.id) reset()
  }

  const toggleDay = (day: number) =>
    setDraft({
      ...draft,
      days: draft.days.includes(day) ? draft.days.filter((d) => d !== day) : [...draft.days, day],
    })

  const stamp = (who: 'child' | 'adult') =>
    update({ ...plan, stamps: { ...plan.stamps, [who]: !plan.stamps[who] } })

  return (
    <div className="together">
      <section>
        <label className="name">
          아이 이름
          <input
            value={plan.childName}
            maxLength={10}
            placeholder="이름이나 별명"
            onChange={(e) => update({ ...plan, childName: e.target.value })}
          />
        </label>

        <form onSubmit={submit}>
          <h2>{editing ? '할 일 고치기' : '무엇을 해 볼까?'}</h2>
          {!editing && (
            <div className="ideas">
              {IDEAS.map((idea) => (
                <button key={idea.title} type="button" onClick={() => setDraft({ ...draft, ...idea })}>
                  {idea.icon} {idea.title}
                </button>
              ))}
            </div>
          )}
          <label>
            할 일
            <input
              value={draft.title}
              maxLength={30}
              placeholder="예: 그림책 한 권 읽기"
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </label>
          <fieldset>
            <legend>그림</legend>
            {ICONS.map((icon) => (
              <button key={icon} type="button" className="chip" aria-label={`그림 ${icon}`}
                aria-pressed={draft.icon === icon} onClick={() => setDraft({ ...draft, icon })}>
                {icon}
              </button>
            ))}
          </fieldset>
          <fieldset>
            <legend>하는 요일</legend>
            {WEEK.map((day) => (
              <button key={day} type="button" className="chip" aria-label={`${DAY_NAMES[day]}요일`}
                aria-pressed={draft.days.includes(day)} onClick={() => toggleDay(day)}>
                {DAY_NAMES[day]}
              </button>
            ))}
          </fieldset>
          <div className="actions">
            <button type="submit" className="primary" disabled={!ready}>{editing ? '고친 내용 저장' : '계획에 넣기'}</button>
            {editing && <button type="button" onClick={reset}>취소</button>}
          </div>
        </form>
      </section>

      <section>
        <h2>우리가 정한 계획</h2>
        {plan.tasks.length === 0 ? (
          <p>아직 비어 있어요. 아이가 하고 싶은 일부터 하나 넣어 보세요.</p>
        ) : (
          <>
            <ul className="tasks">
              {plan.tasks.map((task) => (
                <li key={task.id}>
                  <span className="icon" aria-hidden="true">{task.icon}</span>
                  <span className="title">
                    {task.title}
                    <small>{task.days.length === 7 ? '매일' : WEEK.filter((d) => task.days.includes(d)).map((d) => DAY_NAMES[d]).join(' ')}</small>
                  </span>
                  <button type="button" aria-label={`${task.title} 고치기`} onClick={() => {
                    setEditing(task.id)
                    setDraft({ icon: task.icon, title: task.title, days: task.days })
                    window.scrollTo({ top: 0 })
                  }}>고치기</button>
                  <button type="button" aria-label={`${task.title} 빼기`} onClick={() => remove(task)}>빼기</button>
                </li>
              ))}
            </ul>
            <div className="promise">
              <h3>{promised ? '약속했어요!' : '둘 다 좋으면 도장을 찍어요'}</h3>
              <div className="stamps">
                {([['child', plan.childName || '아이'], ['adult', '어른']] as const).map(([who, label]) => (
                  <button key={who} type="button" aria-pressed={plan.stamps[who]} aria-label={`${label} 도장`} onClick={() => stamp(who)}>
                    <span className={plan.stamps[who] ? 'seal on' : 'seal'} aria-hidden="true">{plan.stamps[who] ? '약속' : ''}</span>
                    {label}
                  </button>
                ))}
              </div>
              {promised
                ? <button type="button" className="primary" onClick={start}>오늘 할 일 보기</button>
                : <p className="hint">할 일을 바꾸면 도장을 다시 찍어요.</p>}
            </div>
          </>
        )}
      </section>
    </div>
  )
}

function Week({ plan, today }: { plan: Plan; today: Date }) {
  const days = weekOf(today)
  const todayKey = dateKey(today)
  const total = days.reduce((sum, day) => sum + (plan.done[dateKey(day)]?.length ?? 0), 0)
  return (
    <section>
      <div className="heading">
        <h2>{total ? `이번 주에 도장 ${total}개를 모았어요` : '이번 주 첫 도장을 기다려요'}</h2>
      </div>
      <ol className="week">
        {days.map((day) => {
          const key = dateKey(day)
          const count = plan.done[key]?.length ?? 0
          return (
            <li key={key} aria-current={key === todayKey ? 'date' : undefined}>
              <span className="day">{DAY_NAMES[day.getDay()]} <small>{day.getDate()}일</small></span>
              <span className="dots" aria-hidden="true">
                {Array.from({ length: count }, (_, i) => <i key={i} />)}
              </span>
              <span>{count > 0 ? `${count}개` : key > todayKey ? '' : key === todayKey ? '아직이에요' : '0개'}</span>
            </li>
          )
        })}
      </ol>
      <p className="hint">어떤 날이 잘됐는지, 다음 주엔 무엇을 바꿀지 같이 이야기해 보세요.</p>
    </section>
  )
}
