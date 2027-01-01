import { useEffect, useState, type FormEvent } from 'react'
import { markClass } from './marks.ts'
import { PlannerRow } from './PlannerRow.tsx'
import Family from './Family.tsx'
import { HomeworkForm, HomeworkList, HomeworkToday } from './Homework.tsx'
import {
  DAY_NAMES, PARENTS, PLACES, WEEK, WHO_NAMES, dateKey, daysLeft, left, newId, openHomework, removeTask, saveTask, toPlan, toggleStamp, weekOf,
  type Changes, type Homework, type Plan, type Task, type Who,
} from './store.ts'
import { takeInvite, useBoard, type Link } from './sync.ts'

type Tab = 'today' | 'plan' | 'week' | 'family'

const invite = takeInvite()

const IDEAS = [
  { icon: '📚', title: '책 읽기' },
  { icon: '✏️', title: '일기 쓰기' },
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

/** 탭 그림: 체크 칸, 연필, 달력, 이어진 기기 두 대 */
const TAB_ICONS: Record<Tab, string> = {
  today: 'M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM8 12l3 3 5-6',
  plan: 'M4 20l1-4L16 5a2.1 2.1 0 0 1 3 3L8 19zM14 7l3 3',
  week: 'M6 5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 10h16M8 3v4M16 3v4',
  family: 'M5 4h9a2 2 0 0 1 2 2v2M10 20H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M15 11h4a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2zM7 17h2',
}

export default function Planner() {
  const sync = useBoard()
  const plan = toPlan(sync.board)
  const who = sync.link?.who ?? null
  const today = useToday()
  const { promised } = plan
  const [tab, setTab] = useState<Tab>(
    sync.canSync && invite && !sync.link ? 'family' : promised || openHomework(plan, today).length > 0 ? 'today' : 'plan',
  )

  const daily = (
    <Today plan={plan} today={today} promised={promised} who={who} change={sync.change} openPlan={() => setTab('plan')} />
  )
  const next = plan.homework.find((homework) => left(homework) > 0)
  const tabs: [Tab, string][] = [['today', '오늘'], ['plan', '같이 계획'], ['week', '이번 주']]
  if (sync.canSync) tabs.push(['family', !sync.link ? '기기 연결' : sync.waiting ? '연결 중…' : '연결됨'])

  return (
    <div className="board">
      <header>
        <div>
          <p className="date">
            {today.getFullYear()}년 {today.getMonth() + 1}월 {today.getDate()}일 {DAY_NAMES[today.getDay()]}요일
          </p>
          <h1>{plan.childName ? `${plan.childName}의 약속판` : '우리 약속판'}</h1>
        </div>
        {next && (
          <p className="d-day">
            {PLACES[next.place]} {next.subject}
            <b>{dDay(daysLeft(next.due, today))}</b>
          </p>
        )}
      </header>
      <nav aria-label="화면">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={TAB_ICONS[id]} /></svg>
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
          <div className="sections">
            {/* 숙제는 길어질 수 있어 매일 할 일을 먼저 둡니다. 약속 전이면 숙제가 먼저입니다. */}
            {promised && daily}
            <HomeworkToday plan={plan} today={today} watching={who !== null && who !== 'child'} change={sync.change} />
            {!promised && daily}
          </div>
        )}
        {tab === 'plan' && <Together plan={plan} today={today} promised={promised} who={who} change={sync.change} start={() => setTab('today')} />}
        {tab === 'week' && <Week plan={plan} today={today} />}
        {tab === 'family' && (
          <Family sync={sync} invite={invite} hasPlan={plan.tasks.length > 0}
            finish={() => setTab('today')} />
        )}
      </main>
    </div>
  )
}

const dDay = (days: number) => (days === 0 ? 'D-day' : days > 0 ? `D-${days}` : `D+${-days}`)

function Today({ plan, today, promised, who, change, openPlan }: {
  plan: Plan
  today: Date
  promised: boolean
  who: Link['who'] | null
  change: (changes: Changes) => void
  openPlan: () => void
}) {
  if (!promised) {
    return (
      <section className="empty">
        <h2>아직 약속 전이에요</h2>
        <p>할 일을 같이 정하고 아이와 부모가 도장을 찍으면 여기에 나타나요.</p>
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
  const watching = who !== null && who !== 'child'
  const complete = count === tasks.length

  return (
    <section>
      <div className="row-head">
        <h2>{complete ? '오늘 약속을 다 지켰어요!' : watching ? '아이가 확인하고 있어요' : '오늘 한 것에 줄 긋기'}</h2>
        <p className="count" aria-live="polite">{tasks.length}개 중 {count}개</p>
      </div>
      <ul className="today">
        {tasks.map((task) => {
          const checked = done.includes(task.id)
          return (
            <li key={task.id} className={markClass(0)}>
              <PlannerRow on={checked} disabled={watching} toggle={() => toggle(task.id)}>
                <span aria-hidden="true">{task.icon}</span> {task.title}
              </PlannerRow>
            </li>
          )
        })}
      </ul>
      {watching
        ? <p className="hint">체크는 아이 기기에서만 할 수 있어요.</p>
        : count > 0 && <p className="hint">잘못 눌렀으면 한 번 더 눌러요.</p>}
    </section>
  )
}

const blank = { icon: '⭐', title: '', days: WEEK }

function Together({ plan, today, promised, who, change, start }: {
  plan: Plan
  today: Date
  promised: boolean
  who: Link['who'] | null
  change: (changes: Changes) => void
  start: () => void
}) {
  const [draft, setDraft] = useState<Omit<Task, 'id'>>(blank)
  const [editing, setEditing] = useState<string | null>(null)
  const [kind, setKind] = useState<'task' | 'homework'>('task')
  const [homework, setHomework] = useState<Homework | null>(null)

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

  // 엄마/아빠를 아직 고르지 않은 예전 연결 기기('adult')는 둘 중 어느 쪽이든 찍을 수 있습니다.
  const canStamp = (by: Who) => who === null || who === by || (who === 'adult' && by !== 'child')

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

        <fieldset>
          <legend>무엇을 넣을까요?</legend>
          {([['task', '요일마다 할 일'], ['homework', '숙제']] as const).map(([id, label]) => (
            <button key={id} type="button" className="chip wide" aria-pressed={kind === id} onClick={() => setKind(id)}>{label}</button>
          ))}
        </fieldset>

        {kind === 'homework' ? (
          <HomeworkForm key={homework?.id ?? 'new'} editing={homework} today={today} change={change} close={() => setHomework(null)} />
        ) : (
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
              <button key={icon} type="button" className="chip picture" aria-label={`그림 ${icon}`}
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
        )}
      </section>

      <section>
        <HomeworkList plan={plan} change={change} edit={(item) => {
          setKind('homework')
          setHomework(item)
          window.scrollTo({ top: 0 })
        }} />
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
                    setKind('task')
                    setEditing(task.id)
                    setDraft({ icon: task.icon, title: task.title, days: task.days })
                    window.scrollTo({ top: 0 })
                  }}>고치기</button>
                  <button type="button" aria-label={`${task.title} 빼기`} onClick={() => remove(task)}>빼기</button>
                </li>
              ))}
            </ul>
            <div className="promise">
              <h3>{promised ? '약속했어요!' : '모두 좋으면 도장을 찍어요'}</h3>
              <div className="stamps">
                {([['child', plan.childName || WHO_NAMES.child], ...PARENTS.map((id) => [id, WHO_NAMES[id]] as const)] as const).map(([by, label]) => (
                  <button key={by} type="button" aria-pressed={plan.stamps[by]} aria-label={`${label} 도장`}
                    disabled={!canStamp(by)} onClick={() => change(toggleStamp(plan, by))}>
                    <span className={plan.stamps[by] ? 'seal on' : 'seal'} aria-hidden="true">{plan.stamps[by] ? '약속' : ''}</span>
                    {label}
                  </button>
                ))}
              </div>
              {promised
                ? <button type="button" className="primary" onClick={start}>오늘 할 일 보기</button>
                : <p className="hint">아이와, 엄마나 아빠 중 한 명이 찍으면 시작해요. 할 일을 바꾸면 도장을 다시 찍어요.{who && ' 각자 자기 기기에서 찍어요.'}</p>}
            </div>
          </>
        )}
      </section>
    </div>
  )
}

/** 하루에 기본으로 그리는 빈칸 수. 더 많이 하면 칸이 늘어납니다. */
const CELLS = 8

function Week({ plan, today }: { plan: Plan; today: Date }) {
  const days = weekOf(today)
  const todayKey = dateKey(today)
  const homeworkDays = plan.homework.flatMap((homework) => homework.items.map((item) => item.doneOn))
  const countOn = (key: string) =>
    (plan.done[key]?.length ?? 0) + homeworkDays.filter((doneOn) => doneOn === key).length
  const total = days.reduce((sum, day) => sum + countOn(dateKey(day)), 0)
  return (
    <section>
      <h2>{total ? `이번 주에 ${total}개를 해냈어요` : '이번 주 첫 칸을 기다려요'}</h2>
      <ol className="week">
        {days.map((day) => {
          const key = dateKey(day)
          const count = countOn(key)
          return (
            <li key={key} aria-current={key === todayKey ? 'date' : undefined}>
              <span className="day">{DAY_NAMES[day.getDay()]} <small>{day.getDate()}일</small></span>
              <span className="cells" aria-hidden="true">
                {Array.from({ length: Math.max(count, CELLS) }, (_, i) => <i key={i} className={i < count ? 'on' : undefined} />)}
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
