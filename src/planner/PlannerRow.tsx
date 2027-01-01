import type { ReactNode } from 'react'

/** 플래너의 한 줄. 체크하면 상자에 표시가 생기고 글자 위로 형광펜이 그어집니다. */
export function PlannerRow({ on, disabled, toggle, children, note }: {
  on: boolean
  disabled: boolean
  toggle: () => void
  children: ReactNode
  note?: string
}) {
  return (
    <button type="button" className="row" aria-pressed={on} disabled={disabled} onClick={toggle}>
      <span className="box" aria-hidden="true">
        {on && <svg viewBox="0 0 28 28"><path d="M5 14c3 2 5 5 6 8C14 13 20 6 28 0" /></svg>}
      </span>
      <span className="title">
        <span className="highlight">{children}</span>
        {note && <small>{note}</small>}
      </span>
    </button>
  )
}
