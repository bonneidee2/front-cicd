import { useState } from 'react'
import { PARENTS, WHO_NAMES, type Who } from './store.ts'
import { readCode, showCode, type Sync } from './sync.ts'

export default function Family({ sync, invite, hasPlan, finish }: {
  sync: Sync
  invite: string
  hasPlan: boolean
  finish: () => void
}) {
  const [who, setWho] = useState<Who | null>(null)
  const [text, setText] = useState(invite)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setMessage('')
    try {
      await work()
    } catch {
      setMessage('연결하지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.')
    } finally {
      setBusy(false)
    }
  }

  if (sync.link) {
    const { code, who: mine } = sync.link
    const url = `${location.origin}${location.pathname}#join=${code}`
    const share = async () => {
      const invitation = `우리 약속판에 연결해요.\n${url}\n홈 화면 앱에서는 이 코드를 넣어요: ${showCode(code)}`
      try {
        if (navigator.share) await navigator.share({ text: invitation })
        else {
          await navigator.clipboard.writeText(invitation)
          setMessage('초대 메시지를 복사했어요. 다른 기기로 보내 주세요.')
        }
      } catch (error) {
        if ((error as Error).name !== 'AbortError') setMessage('보내지 못했어요. 위 코드를 직접 넣어 주세요.')
      }
    }
    return (
      <section className="family">
        <h2>{mine === 'adult' ? '엄마인가요, 아빠인가요?' : `${WHO_NAMES[mine]} 기기로 연결했어요`}</h2>
        {mine !== 'child' && (
          <fieldset>
            <legend>이 기기는 누가 써요?</legend>
            {PARENTS.map((id) => (
              <button key={id} type="button" className="chip wide" aria-pressed={mine === id} onClick={() => sync.setWho(id)}>{WHO_NAMES[id]}</button>
            ))}
          </fieldset>
        )}
        <p>다른 기기에서 ‘기기 연결’을 열고 이 코드를 넣어요.</p>
        <p className="code">{showCode(code)}</p>
        <p className="hint">이 코드를 아는 사람은 계획을 보고 고칠 수 있어요. 가족에게만 보내 주세요.</p>
        {message && <p role="status">{message}</p>}
        <div className="actions">
          <button type="button" className="primary" onClick={share}>초대 보내기</button>
          <button type="button" onClick={finish}>약속판 보기</button>
          <button type="button" onClick={() => {
            if (window.confirm('이 기기의 연결을 끊을까요? 지금까지의 내용은 이 기기에 남아요.')) sync.leave()
          }}>연결 끊기</button>
        </div>
      </section>
    )
  }

  const code = readCode(text)
  const join = () => run(async () => {
    if (!code || !who) return
    if (hasPlan && !window.confirm('이 기기에 있던 계획은 지워지고 가족의 계획으로 바뀌어요. 연결할까요?')) return
    if (await sync.join(code, who)) finish()
    else setMessage('이 코드의 약속판을 찾지 못했어요. 코드를 다시 확인해 주세요.')
  })

  return (
    <section className="family">
      <h2>기기 연결</h2>
      <p>각자 기기에서 같은 계획을 봐요. 할 일 체크는 아이 기기에서만 할 수 있어요.</p>
      <fieldset disabled={busy}>
        <legend>이 기기는 누가 써요?</legend>
        {(['child', ...PARENTS] as const).map((id) => (
          <button key={id} type="button" className="chip wide" aria-pressed={who === id} onClick={() => setWho(id)}>{WHO_NAMES[id]}</button>
        ))}
      </fieldset>
      {message && <p className="warning" role="alert">{message}</p>}
      <div className="choices">
        <div>
          <h3>처음 연결해요</h3>
          <p>이 기기의 계획으로 가족 코드를 만들어요.</p>
          <button type="button" className={code ? '' : 'primary'} disabled={!who || busy} onClick={() => run(() => sync.create(who!))}>가족 코드 만들기</button>
        </div>
        <div>
          <h3>코드를 받았어요</h3>
          <label>
            가족 코드
            <input value={text} autoCapitalize="characters" autoComplete="off" spellCheck={false}
              placeholder="코드나 받은 메시지 붙여 넣기" onChange={(e) => setText(e.target.value)} />
          </label>
          <button type="button" className={code ? 'primary' : ''} disabled={!who || !code || busy} onClick={join}>연결하기</button>
        </div>
      </div>
      <p className="hint">연결하면 별명, 할 일, 체크한 기록이 인터넷 저장소에 올라가요. 실명 대신 별명을 써 주세요.</p>
    </section>
  )
}
