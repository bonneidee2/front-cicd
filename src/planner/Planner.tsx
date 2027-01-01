import { useEffect, useState, type FormEvent } from 'react'
import Family from './Family.tsx'
import {
  DAY_NAMES, WEEK, dateKey, newId, removeTask, saveTask, toPlan, weekOf, type Changes, type Plan, type Task, type Who,
} from './store.ts'
import { takeInvite, useBoard } from './sync.ts'

type Tab = 'today' | 'plan' | 'week' | 'family'

const invite = takeInvite()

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
  const sync = useBoard()
  const plan = toPlan(sync.board)
  const who = sync.link?.who ?? null
  const today = useToday()
  const promised = plan.tasks.length > 0 && plan.stamps.child && plan.stamps.adult
  const [tab, setTab] = useState<Tab>(
    sync.canSync && invite && !sync.link ? 'family' : promised ? 'today' : 'plan',
  )

  return (
    <div className="board">
      <header>
        <div>
          <p className="date">
            {today.getMonth() + 1}월 {today.getDate()}일 {DAY_NAMES[today.getDay()]}요일
          </p>
          <h1>{plan.childName ? `${plan.childName}의 약속판` : '우리 약속판'}</h1>
        </div>
        {sync.canSync && (
          <button type="button" aria-current={tab === 'family' ? 'page' : undefined} onClick={() => setTab('family')}>
            {!sync.link ? '기기 연결' : sync.waiting ? '연결 기다리는 중' : '연결됨'}
          </button>
        )}
      </header>
      <nav aria-label="화면">
        {([['today', '오늘'], ['plan', '같이 계획'], ['week', '이번 주']] as const).map(([id, label]) => (
          <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
      <main>
        {!sync.saved && (
          <p className="warning" role="alert">
            이 브라우저에 저장할 수 없어요. 사생활 보호 모드를 끄고 다시 열어 주세요.
          </p>
        )}
        {tab === 'today' && (
          <Today plan={plan} today={today} promised={promised} who={who} change={sync.change} openPlan={() => setTab('plan')} />
        )}
        {tab === 'plan' && <Together plan={plan} promised={promised} who={who} change={sync.change} start={() => setTab('today')} />}
        {tab === 'week' && <Week plan={plan} today={today} />}
        {tab === 'family' && (
          <Family sync={sync} invite={invite} hasPlan={plan.tasks.length > 0}
            finish={() => setTab('today')} />
        )}
      </main>
    </div>
  )
}

function Today({ plan, today, promised, who, change, openPlan }: {
  plan: Plan
  today: Date
  promised: boolean
  who: Who | null
  change: (changes: Changes) => void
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

  const toggle = (id: string) => change({ [`done/${key}/${id}`]: done.includes(id) ? null : true })
  const watching = who === 'adult'
  const complete = count === tasks.length

  return (
    <section>
      <div className="heading">
        <h2>{complete ? '오늘 약속을 다 지켰어요!' : watching ? '아이가 확인하고 있어요' : '다 했으면 눌러서 도장 쾅!'}</h2>
        <p className="count" aria-live="polite">{tasks.length}개 중 {count}개</p>
      </div>
      <ul className="today">
        {tasks.map((task) => {
          const checked = done.includes(task.id)
          return (
            <li key={task.id}>
              <button type="button" aria-pressed={checked} disabled={watching} onClick={() => toggle(task.id)}>
                <span className="icon" aria-hidden="true">{task.icon}</span>
                <span className="title">{task.title}</span>
                <span className={checked ? 'seal on' : 'seal'} aria-hidden="true">{checked ? '했어요' : ''}</span>
              </button>
            </li>
          )
        })}
      </ul>
      {watching
        ? <p className="hint">도장은 아이 기기에서만 찍을 수 있어요.</p>
        : count > 0 && <p className="hint">잘못 눌렀으면 한 번 더 눌러요.</p>}
    </section>
  )
}

const blank = { icon: '⭐', title: '', days: WEEK }

function Together({ plan, promised, who, change, start }: {
  plan: Plan
  promised: boolean
  who: Who | null
  change: (changes: Changes) => void
  start: () => void
}) {
  const [draft, setDraft] = useState<Omit<Task, 'id'>>(blank)
  const [editing, setEditing] = useState<string | null>(null)

  const reset = () => {
    setDraft(blank)
    setEditing(null)
  }
  const ready = draft.title.trim() !== '' && draft.days.length > 0

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!ready) return
    change(saveTask({ ...draft, title: draft.title.trim(), id: editing ?? newId() }))
    reset()
  }

  const remove = (task: Task) => {
    if (!window.confirm(`'${task.title}'을(를) 계획에서 뺄까요?`)) return
    change(removeTask(task.id))
    if (editing === task.id) reset()
  }

  const toggleDay = (day: number) =>
    setDraft({
      ...draft,
      days: draft.days.includes(day) ? draft.days.filter((d) => d !== day) : [...draft.days, day],
    })

  const stamp = (by: Who) => change({ [`stamps/${by}`]: plan.stamps[by] ? null : plan.rev })

  return (
    <div className="together">
      <section>
        <label className="name">
          아이 이름
          <input
            value={plan.childName}
            maxLength={10}
            placeholder="이름이나 별명"
            onChange={(e) => change({ childName: e.target.value })}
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
                {([['child', plan.childName || '아이'], ['adult', '어른']] as const).map(([by, label]) => (
                  <button key={by} type="button" aria-pressed={plan.stamps[by]} aria-label={`${label} 도장`}
                    disabled={who !== null && who !== by} onClick={() => stamp(by)}>
                    <span className={plan.stamps[by] ? 'seal on' : 'seal'} aria-hidden="true">{plan.stamps[by] ? '약속' : ''}</span>
                    {label}
                  </button>
                ))}
              </div>
              {promised
                ? <button type="button" className="primary" onClick={start}>오늘 할 일 보기</button>
                : <p className="hint">할 일을 바꾸면 도장을 다시 찍어요.{who && ' 각자 자기 기기에서 찍어요.'}</p>}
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
