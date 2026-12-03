import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
  type WheelEvent,
} from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Icon } from '@phosphor-icons/react'
import { lineDiff } from '../core/diff'
import citadel from '../assets/art/citadel.jpg'
import './tokens.css'
import './ui.css'

export const ScreenInfo = createContext<{ title: string }>({ title: '' })

function Head({ title, side }: { title: ReactNode; side?: ReactNode }) {
  return (
    <header className="ui-page-head">
      <div className="ui-page-names">
        <h1 className="ui-page-title">{title}</h1>
      </div>
      {side && <div className="ui-page-actions">{side}</div>}
    </header>
  )
}

export function Page({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <section className="ui-page">
      <Head title={title} side={actions} />
      {children}
    </section>
  )
}

export function Scene({ children, dock, chips }: { children?: ReactNode; dock?: ReactNode; chips?: ReactNode }) {
  const { title } = useContext(ScreenInfo)
  return (
    <section className="ui-scene">
      <img className="ui-scene-art" src={citadel} alt="" aria-hidden />
      {(title || chips) && <Head title={title} side={chips && <div className="ui-chips">{chips}</div>} />}
      <div className="ui-scene-main">{children}</div>
      {dock}
    </section>
  )
}

export function Chip({ icon: IconMark, title, note, onClick }: { icon?: Icon; title: ReactNode; note?: ReactNode; onClick?: () => void }) {
  return (
    <button type="button" className="ui-chip" onClick={onClick} title={typeof note === 'string' ? note : undefined}>
      {IconMark && <IconMark size={18} weight="regular" aria-hidden />}
      <span className="ui-chip-text">
        <span>{title}</span>
        {note && <span className="ui-chip-note">{note}</span>}
      </span>
    </button>
  )
}

export function Carousel<T>({
  items,
  at,
  onAt,
  render,
  shape,
}: {
  items: T[]
  at: number
  onAt: (index: number) => void
  render: (item: T, index: number, active: boolean) => ReactNode
  shape?: 'phone'
}) {
  const lock = useRef(0)
  const drag = useRef<{ x: number; moved: boolean } | null>(null)
  const last = items.length - 1
  const step = (by: number) => onAt(Math.max(0, Math.min(last, at + by)))
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || (event.target as HTMLElement).closest('input, textarea, select')) return
      if (event.key === 'ArrowRight') onAt(Math.min(last, at + 1))
      if (event.key === 'ArrowLeft') onAt(Math.max(0, at - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [at, last, onAt])
  const onWheel = (event: WheelEvent) => {
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
    const now = Date.now()
    if (Math.abs(delta) < 14 || now - lock.current < 420) return
    lock.current = now
    step(delta > 0 ? 1 : -1)
  }
  return (
    <div
      className="ui-reel"
      data-shape={shape}
      onWheel={onWheel}
      onPointerDown={(event) => {
        drag.current = { x: event.clientX, moved: false }
      }}
      onPointerMove={(event) => {
        if (drag.current && Math.abs(event.clientX - drag.current.x) > 56) {
          step(event.clientX < drag.current.x ? 1 : -1)
          drag.current = { x: event.clientX, moved: true }
        }
      }}
      onPointerUp={() => {
        const moved = drag.current?.moved
        drag.current = null
        if (moved) lock.current = Date.now()
      }}
      onPointerLeave={() => {
        drag.current = null
      }}
    >
      {items.map((item, index) => (
        <div
          key={index}
          className="ui-slide"
          data-active={index === at || undefined}
          style={{ '--offset': index - at, '--far': Math.abs(index - at) } as CSSProperties}
          onClick={() => {
            if (index !== at && Date.now() - lock.current > 250) onAt(index)
          }}
        >
          {render(item, index, index === at)}
        </div>
      ))}
    </div>
  )
}

export function Card({
  top,
  big,
  text,
  foot,
  tone,
  children,
}: {
  top?: [ReactNode, ReactNode?]
  big?: ReactNode
  text?: ReactNode
  foot?: [ReactNode, ReactNode?]
  tone?: 'dark' | 'lime'
  children?: ReactNode
}) {
  return (
    <div className="ui-card" data-tone={tone}>
      <div className="ui-card-body">
        {big && <div className="ui-card-big">{big}</div>}
        {text && <p className="ui-card-text">{text}</p>}
        {children}
      </div>
      {top && (
        <div className="ui-card-line">
          <span>{top[0]}</span>
          <span>{top[1]}</span>
        </div>
      )}
      {foot && (
        <div className="ui-card-line">
          <span>{foot[0]}</span>
          <span>{foot[1]}</span>
        </div>
      )}
    </div>
  )
}

export function List({ children }: { children: ReactNode }) {
  return <div className="ui-list">{children}</div>
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="ui-note">{children}</p>
}

export function Dock({ side, headline, children }: { side?: ReactNode; headline?: ReactNode; children?: ReactNode }) {
  return (
    <div className="ui-dock">
      {side && <div className="ui-dock-side">{side}</div>}
      {headline && <h2 className="ui-headline">{headline}</h2>}
      {children && <div className="ui-dock-actions">{children}</div>}
    </div>
  )
}

export function Headline({ children }: { children: ReactNode }) {
  return <h2 className="ui-headline">{children}</h2>
}

export function Meta({ items }: { items: [label: string, value: ReactNode, tone?: 'alert'][] }) {
  return (
    <dl className="ui-meta">
      {items.map(([label, value, tone]) => (
        <div key={label} data-tone={tone}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Helpers({ children }: { children: ReactNode }) {
  return <div className="ui-helpers">{children}</div>
}

export function Helper({ children, note, onClick }: { children: ReactNode; note?: ReactNode; onClick?: () => void }) {
  return (
    <button type="button" className="ui-helper" onClick={onClick}>
      <span>{children}</span>
      {note && <span className="ui-helper-note">{note}</span>}
    </button>
  )
}

export function Rows({ children }: { children: ReactNode }) {
  return <div className="ui-rows">{children}</div>
}

export function Row({ label, code, picked, onClick, children }: { label: ReactNode; code?: ReactNode; picked?: boolean; onClick?: () => void; children?: ReactNode }) {
  return (
    <div className="ui-row" data-picked={picked || undefined}>
      <button type="button" className="ui-row-head" aria-pressed={picked} onClick={onClick}>
        <span className="ui-row-label">{label}</span>
        {code && <span className="ui-row-code">{code}</span>}
      </button>
      {picked && children && <div className="ui-row-body">{children}</div>}
    </div>
  )
}

export function Ask({
  value,
  onChange,
  onSubmit,
  placeholder,
  button,
  disabled,
  autoFocus,
}: {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  placeholder: string
  button: string
  disabled?: boolean
  autoFocus?: boolean
}) {
  return (
    <form
      className="ui-ask"
      onSubmit={(event) => {
        event.preventDefault()
        if (value.trim() && !disabled) onSubmit()
      }}
    >
      <input className="ui-ask-input" value={value} placeholder={placeholder} aria-label={placeholder} autoFocus={autoFocus} onChange={(event) => onChange(event.target.value)} />
      <Button type="submit" variant="primary" size="big" disabled={disabled || !value.trim()}>
        {button}
      </Button>
    </form>
  )
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'quiet' | 'danger'
  size?: 'big'
  icon?: Icon
  kbd?: string
}

export function Button({ variant = 'quiet', size, icon: IconMark, kbd, children, type = 'button', ...rest }: ButtonProps) {
  return (
    <button {...rest} type={type} className={['ui-button', rest.className].filter(Boolean).join(' ')} data-variant={variant} data-size={size}>
      {variant === 'primary' && <span className="ui-button-dot" aria-hidden />}
      {IconMark && <IconMark size={17} weight="regular" aria-hidden />}
      <span>
        {children}
        {kbd && <span className="ui-button-kbd"> ({kbd})</span>}
      </span>
    </button>
  )
}

function FieldShell({ id, label, hint, error, children }: { id: string; label?: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode }) {
  return (
    <div className="ui-field">
      {label && (
        <label className="ui-label" htmlFor={id}>
          {label}
        </label>
      )}
      {children}
      {error ? (
        <span className="ui-field-error">
          <span className="ui-square" data-tone="accent" />
          {error}
        </span>
      ) : (
        hint && <span className="ui-small">{hint}</span>
      )}
    </div>
  )
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode; hint?: ReactNode; error?: ReactNode }

export function Field({ label, hint, error, id, ...rest }: FieldProps) {
  const auto = useId()
  return (
    <FieldShell id={id ?? auto} label={label} hint={hint} error={error}>
      <input {...rest} id={id ?? auto} className="ui-input" aria-invalid={error ? true : undefined} />
    </FieldShell>
  )
}

type TextAreaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: ReactNode; hint?: ReactNode; error?: ReactNode }

export function TextArea({ label, hint, error, id, rows = 5, ...rest }: TextAreaProps) {
  const auto = useId()
  return (
    <FieldShell id={id ?? auto} label={label} hint={hint} error={error}>
      <textarea {...rest} rows={rows} id={id ?? auto} className="ui-input" aria-invalid={error ? true : undefined} />
    </FieldShell>
  )
}

export interface SelectOption<T extends string> {
  value: T
  label: string
}

export function Select<T extends string>({
  label,
  hint,
  value,
  options,
  onChange,
  disabled,
}: {
  label?: ReactNode
  hint?: ReactNode
  value: T
  options: SelectOption<T>[]
  onChange: (value: T) => void
  disabled?: boolean
}) {
  const id = useId()
  return (
    <FieldShell id={id} label={label} hint={hint}>
      <select id={id} className="ui-input" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldShell>
  )
}

export function Panel({ title, glass, children, style }: { title?: ReactNode; glass?: boolean; children?: ReactNode; style?: CSSProperties }) {
  return (
    <section className="ui-panel" data-glass={glass || undefined} style={style}>
      {title && <h2 className="ui-panel-title">{title}</h2>}
      {children}
    </section>
  )
}

export function Square({ tone }: { tone?: 'accent' }) {
  return <span className="ui-square" data-tone={tone} aria-hidden />
}

export function Tag({ tone = 'plain', children }: { tone?: 'plain' | 'accent' | 'quiet' | 'alert'; children: ReactNode }) {
  return (
    <span className="ui-tag" data-tone={tone}>
      {children}
    </span>
  )
}

export function Empty({ title, text, action }: { title: ReactNode; text?: ReactNode; action?: ReactNode; ghost?: string }) {
  return (
    <div className="ui-empty">
      <h2 className="ui-empty-title">{title}</h2>
      {text && <p className="ui-empty-text">{text}</p>}
      {action && <div className="ui-empty-action">{action}</div>}
    </div>
  )
}

export function Working({ text, startedAt }: { text: ReactNode; startedAt?: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!startedAt) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [startedAt])
  return (
    <div className="ui-working" role="status" aria-live="polite">
      <span className="ui-working-mark" aria-hidden />
      <span className="ui-working-text">{text}</span>
      {startedAt && <span className="ui-working-time">{Math.max(0, Math.round((now - startedAt) / 1000))} s</span>}
      <div className="ui-working-track" />
    </div>
  )
}

export function ErrorNote({ title = 'That did not work', text, action }: { title?: ReactNode; text: ReactNode; action?: ReactNode }) {
  return (
    <div className="ui-error" role="alert">
      <Square tone="accent" />
      <div className="ui-error-body">
        <span className="ui-error-title">{title}</span>
        <span className="ui-error-text">{text}</span>
        {action && <div className="ui-error-action">{action}</div>}
      </div>
    </div>
  )
}

export function Diff({ before, after, reason, tag }: { before: string; after: string; reason?: ReactNode; tag?: ReactNode }) {
  const pairs = lineDiff(before, after)
  return (
    <div className="ui-diff">
      {pairs.map((pair, i) => (
        <div className="ui-diff-pair" key={i}>
          {pair.before !== null && (
            <div className="ui-diff-before">
              <span className="ui-diff-mark">Before</span>
              <s className="ui-diff-line">{pair.before}</s>
            </div>
          )}
          {i === pairs.length - 1 && reason && <span className="ui-diff-reason">{reason}</span>}
          {pair.after !== null && (
            <div className="ui-diff-after">
              <span className="ui-diff-mark">Now</span>
              <span className="ui-diff-line">{pair.after}</span>
              {i === pairs.length - 1 && tag && <Tag tone="accent">{tag}</Tag>}
            </div>
          )}
        </div>
      ))}
      {pairs.length === 0 && reason && <span className="ui-diff-reason">{reason}</span>}
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="ui-kbd">{children}</kbd>
}

export interface Column<Row> {
  key: string
  label: ReactNode
  align?: 'left' | 'right'
  width?: number | string
  render: (row: Row) => ReactNode
}

export function Table<Row>({
  columns,
  rows,
  rowKey,
  onRowClick,
  selectedKey,
}: {
  columns: Column<Row>[]
  rows: Row[]
  rowKey: (row: Row) => string | number
  onRowClick?: (row: Row) => void
  selectedKey?: string | number | null
}) {
  return (
    <table className="ui-table">
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column.key} data-align={column.align} style={{ width: column.width }}>
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const key = rowKey(row)
          return (
            <tr
              key={key}
              data-clickable={onRowClick ? true : undefined}
              data-selected={selectedKey === key || undefined}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
            >
              {columns.map((column) => (
                <td key={column.key} data-align={column.align}>
                  {column.render(row)}
                </td>
              ))}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (id: T) => void }) {
  return (
    <div className="ui-tabs" role="tablist">
      {tabs.map((tab) => (
        <button key={tab.id} type="button" role="tab" className="ui-tab" aria-selected={tab.id === value} onClick={() => onChange(tab.id)}>
          {tab.label}
        </button>
      ))}
    </div>
  )
}

export function Score({ value, pass = 8.5, label }: { value: number | null; pass?: number; label?: ReactNode }) {
  const score = value === null ? 0 : Math.max(0, Math.min(10, value))
  return (
    <span
      className="ui-score"
      data-low={value !== null && score < pass ? true : undefined}
      data-pass={value !== null && score >= pass ? true : undefined}
      aria-label={`Score ${value ?? 'none'} of 10`}
    >
      <span className="ui-score-cells">
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} className="ui-score-cell" style={{ '--fill': `${Math.max(0, Math.min(1, score - i)) * 100}%` } as CSSProperties} />
        ))}
      </span>
      <span className="ui-score-value">
        {value === null ? '–' : score.toFixed(1)}
        <span className="ui-score-of"> / 10</span>
      </span>
      {label && <span className="ui-mono">{label}</span>}
    </span>
  )
}

export function Bar({ value, max, label, display }: { value: number; max: number; label?: ReactNode; display?: ReactNode }) {
  const width = max > 0 ? Math.max(0, Math.min(1, value / max)) * 100 : 0
  return (
    <div className="ui-bar">
      {(label || display !== undefined) && (
        <div className="ui-bar-head">
          <span>{label}</span>
          <span>{display ?? value}</span>
        </div>
      )}
      <div className="ui-bar-track">
        <div className="ui-bar-fill" style={{ transform: `scaleX(${width / 100})` }} />
      </div>
    </div>
  )
}

export function Sparkline({ values, width = 120, height = 32 }: { values: number[]; width?: number; height?: number }) {
  const wash = useId()
  if (values.length < 2) return <svg className="ui-sparkline" width={width} height={height} aria-hidden />
  const min = Math.min(...values)
  const span = Math.max(...values) - min || 1
  const points = values.map((v, i) => [(i / (values.length - 1)) * width, height - ((v - min) / span) * height])
  const [lx, ly] = points[points.length - 1]
  const line = points.map((p) => p.join(',')).join(' ')
  return (
    <svg className="ui-sparkline" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <defs>
        <linearGradient id={wash} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--accent-glacial)" stopOpacity={0.45} />
          <stop offset="1" stopColor="var(--accent-glacial)" stopOpacity={0.04} />
        </linearGradient>
      </defs>
      <polygon points={`0,${height} ${line} ${width},${height}`} fill={`url(#${wash})`} />
      <polyline points={line} fill="none" stroke="var(--accent-cerulean)" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lx} cy={ly} r={3} fill="var(--accent-cerulean)" />
    </svg>
  )
}

export function BigNumber({ value, unit, label }: { value: ReactNode; unit?: ReactNode; label?: ReactNode }) {
  return (
    <div className="ui-big">
      <span className="ui-big-value">
        {value}
        {unit && <span className="ui-big-unit">{unit}</span>}
      </span>
      {label && <span className="ui-mono">{label}</span>}
    </div>
  )
}

export function Sheet({ open, onClose, children, style }: { open: boolean; onClose: () => void; children: ReactNode; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    const onDown = (event: MouseEvent) => ref.current && !ref.current.contains(event.target as Node) && onClose()
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onDown)
    }
  }, [open, onClose])
  if (!open) return null
  return (
    <div ref={ref} className="ui-sheet" style={style}>
      {children}
    </div>
  )
}

export function Prose({ markdown }: { markdown: string }) {
  return (
    <div className="ui-prose">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
    </div>
  )
}

export function Plate({ icon: IconMark, code, right, children, className }: { icon?: Icon; code?: ReactNode; right?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <section className={className ? `ui-plate ${className}` : 'ui-plate'}>
      {(code || right) && (
        <header className="ui-plate-head">
          {IconMark && <IconMark size={18} weight="light" aria-hidden />}
          <h2 className="ui-plate-code">{code}</h2>
          {right && <span className="ui-plate-right">{right}</span>}
        </header>
      )}
      {children}
    </section>
  )
}

export function PixelBadge({ children }: { children: ReactNode }) {
  return <span className="ui-pixel">{children}</span>
}

export function Receipt({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  return onClick ? (
    <button type="button" className="ui-receipt" onClick={onClick}>
      {children}
    </button>
  ) : (
    <span className="ui-receipt">{children}</span>
  )
}
