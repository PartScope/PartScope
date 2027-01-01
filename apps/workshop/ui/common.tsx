import type { DeskState, AuditIssue } from './desk.ts'
import type { Source } from '../engine/project-types.ts'
import type { LucideIcon } from 'lucide-react'
import { $t, msgText } from '@partscope/i18n'
import React, { useContext, createContext, useRef, useEffect, useState } from 'react'
import {
  ArrowRight,
  TriangleAlert,
  ChevronRight,
  X,
  Info,
  LoaderCircle,
  PanelRightClose,
  Download,
  Search,
  FileImage,
  FileText,
  FileDigit,
  CircuitBoard,
  CheckCircle2,
  ArrowUpRight,
} from 'lucide-react'
import { errorMessage, docImage, grab } from './api'

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: LucideIcon
  kind?: string
  block?: boolean
}
type PanelProps = React.PropsWithChildren<{ className?: string; title?: React.ReactNode }>
type FieldProps = React.PropsWithChildren<{
  className?: string
  label?: React.ReactNode
  hint?: React.ReactNode
  wide?: boolean
  required?: boolean
}>
type TextProps = FieldProps &
  Omit<React.HTMLAttributes<HTMLInputElement | HTMLTextAreaElement>, 'onChange'> & {
    maxLength?: number
    minLength?: number
    pattern?: string
    min?: string | number
    max?: string | number
    step?: string | number
    disabled?: boolean
    readOnly?: boolean
    autoComplete?: string
    name?: string
    placeholder?: string
    list?: string
  } & {
    type?: string
    value?: string | number | null
    textarea?: boolean
    rows?: number
    onChange?: (text: string) => void
  }
type Menu = ReadonlyArray<readonly (string | number)[]> | Record<string, string>
type TabOptions = Record<string, string> | ReadonlyArray<readonly React.ReactNode[]>
type SelectProps = FieldProps &
  Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange'> & {
    options?: Menu
    empty?: string
    onChange: (value: string) => void
  }
export const Desk = createContext<DeskState | null>(null)
export function useWorkspace() {
  const ctx = useContext(Desk)
  if (!ctx) throw new Error('Workshop provider missing')
  return ctx
}
export function useDesk() {
  const ctx = useWorkspace()
  const { snap, doc } = ctx
  if (!snap || !doc) throw new Error('No active project')
  return { ...ctx, snap, doc }
}
export function IconBtn({
  icon: Icon,
  label,
  children,
  className = '',
  active,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; active?: boolean }) {
  return (
    <button
      type="button"
      title={$t(label)}
      aria-label={$t(label)}
      className={'iconBtn ' + (active ? 'on ' : '') + className}
      {...props}
    >
      {Icon ? <Icon size={17} /> : children}
    </button>
  )
}
export function Button({
  icon: Icon,
  kind = '',
  block,
  children,
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button type={type} className={['btn', kind, block ? 'full' : '', className].join(' ')} {...props}>
      {Icon && <Icon size={16} />} {children}
    </button>
  )
}
export function DownloadBtn({ url, name, ...props }: ButtonProps & { url: string; name: string }) {
  const { notify } = useWorkspace()
  return (
    <Button
      icon={Download}
      onClick={() => grab(url, name).catch((e: unknown) => notify(errorMessage(e), 'error'))}
      {...props}
    />
  )
}
export function Ext({
  url,
  children,
  className = 'external',
  ...rest
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & { url?: string }) {
  return url ? (
    <a className={className} href={url} target="_blank" rel="noopener noreferrer" {...rest}>
      {children}
      <ArrowUpRight size={14} />
    </a>
  ) : null
}
export function Spinner({ children }: React.PropsWithChildren) {
  return (
    <div className="spinRow" role="status">
      <LoaderCircle size={17} className="spin" />
      {$t(children || msgText('workshop.reading2'))}
    </div>
  )
}
export function Modal({
  title,
  onClose,
  children,
  className = '',
  narrow,
  footer,
}: React.PropsWithChildren<{
  title: string
  onClose: () => void
  className?: string
  narrow?: boolean
  footer?: React.ReactNode
}>) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={'modal ' + className + (narrow ? ' small' : '')}
      aria-label={$t(title)}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const b = e.currentTarget.getBoundingClientRect()
          if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
            onClose()
        }
      }}
    >
      <header>
        <h2>{$t(title)}</h2>
        <IconBtn icon={X} label={msgText('builder.off')} onClick={onClose} />
      </header>
      <div className="modalBody">{children}</div>
      {footer && <footer>{$t(footer)}</footer>}
    </dialog>
  )
}
export function Field({ label, hint, children, wide, required, className = '' }: FieldProps) {
  return (
    <label className={'field ' + (wide ? 'span ' : '') + className}>
      {label && (
        <span>
          {$t(label)}
          {required && <i> *</i>}
        </span>
      )}
      {children}
      {hint && <small>{$t(hint)}</small>}
    </label>
  )
}
export function Input({
  label,
  hint,
  wide,
  required,
  value,
  onChange,
  textarea,
  type = 'text',
  ...rest
}: TextProps) {
  const El = textarea ? 'textarea' : 'input'
  return (
    <Field {...{ label, hint, wide, required }}>
      <El
        type={textarea ? undefined : type}
        value={value ?? ''}
        required={required}
        onChange={(e) => onChange?.(e.target.value)}
        {...rest}
      />
    </Field>
  )
}
export function Select({
  label,
  hint,
  wide,
  options = {},
  empty,
  required,
  value,
  onChange,
  children,
  ...rest
}: SelectProps) {
  const menu: ReadonlyArray<readonly (string | number)[]> = Array.isArray(options)
    ? options
    : Object.entries(options)
  return (
    <Field {...{ label, hint, wide, required }}>
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} required={required} {...rest}>
        {empty != null && <option value="">{$t(empty)}</option>}
        {menu.map(([v, name]) => (
          <option value={v} key={v}>
            {$t(name)}
          </option>
        ))}
        {children}
      </select>
    </Field>
  )
}
export function SourceSelect({
  filter = () => true,
  empty = '选择已归档资料',
  ...rest
}: Omit<SelectProps, 'options'> & { filter?: (s: Source) => boolean }) {
  const { doc } = useDesk()
  return (
    <Select
      empty={empty}
      options={doc.sources.filter((s) => !s.quarantine && filter(s)).map((s) => [s.id, s.label])}
      {...rest}
    />
  )
}
export function fields<T extends object>(obj: T, setObj: React.Dispatch<React.SetStateAction<T>>) {
  return (key: keyof T) => ({
    value: String(obj[key] ?? ''),
    onChange: (v: string) => setObj((o) => ({ ...o, [key]: v })),
  })
}
export function Numeric({ step = 'any', ...rest }: TextProps) {
  return <Input type="number" step={step} inputMode="decimal" {...rest} />
}
export function Toggle({
  checked,
  onChange,
  children,
  ...props
}: React.PropsWithChildren<{ checked?: boolean; onChange: (checked: boolean) => void; disabled?: boolean }>) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} {...props} />
      <span>{children}</span>
    </label>
  )
}
export function Tabs({
  value,
  onChange,
  options,
  className = '',
  label = '切换显示',
}: {
  value: string
  onChange: (value: string) => void
  options: TabOptions
  className?: string
  label?: string
}) {
  const tabs: ReadonlyArray<readonly React.ReactNode[]> = Array.isArray(options)
    ? options
    : Object.entries(options)
  return (
    <div className={'segments ' + className} role="group" aria-label={$t(label)}>
      {tabs.map(([v, title]) => (
        <button
          key={String(v)}
          type="button"
          onClick={() => onChange(String(v))}
          aria-pressed={value === v}
          className={value === v ? 'on' : ''}
        >
          {$t(title)}
        </button>
      ))}
    </div>
  )
}
export function Pill({ type = '', children }: React.PropsWithChildren<{ type?: string }>) {
  return <span className={'pill ' + type}>{children}</span>
}
export function Note({
  type = '',
  children,
  icon: Icon,
}: React.PropsWithChildren<{ type?: string; icon?: LucideIcon }>) {
  const I = Icon || (type === 'warn' ? TriangleAlert : type === 'ok' ? CheckCircle2 : Info)
  return (
    <div className={'note ' + type}>
      <I size={16} />
      <div>{children}</div>
    </div>
  )
}
export function SearchBox({
  value,
  onChange,
  placeholder,
  children,
  onKeyDown,
  ...rest
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> & {
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div className="searchbox">
      <Search size={16} />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={$t(placeholder)}
        placeholder={$t(placeholder)}
        onKeyDown={onKeyDown}
        {...rest}
      />
      {value && <IconBtn label={msgText('builder.clearSearch')} icon={X} onClick={() => onChange('')} />}
      {children}
    </div>
  )
}
export function Stat({
  label,
  children,
  detail,
}: React.PropsWithChildren<{ label: string; detail?: React.ReactNode }>) {
  return (
    <div className="stat">
      <span>{$t(label)}</span>
      <strong>{children}</strong>
      {detail && <small>{$t(detail)}</small>}
    </div>
  )
}
export function KeyVal({
  k,
  children,
  mono,
}: React.PropsWithChildren<{ k: React.ReactNode; mono?: boolean }>) {
  return (
    <div className="kv">
      <span>{$t(k)}</span>
      <b className={mono ? 'mono' : ''}>{children || '—'}</b>
    </div>
  )
}
export function Section({
  title,
  action,
  children,
  className = '',
}: PanelProps & { action?: React.ReactNode }) {
  return (
    <section className={'chunk ' + className}>
      {title && (
        <div className="chunkHead">
          <h3>{$t(title)}</h3>
          {$t(action)}
        </div>
      )}
      {children}
    </section>
  )
}
export function Main({
  title,
  subtitle,
  actions,
  children,
  className = '',
}: PanelProps & { actions?: React.ReactNode; subtitle?: React.ReactNode }) {
  return (
    <section className={'workspace ' + className}>
      {title && (
        <header className="spaceTitle">
          <div>
            <h1>{$t(title)}</h1>
            {subtitle && <p>{$t(subtitle)}</p>}
          </div>
          <div className="actions">{$t(actions)}</div>
        </header>
      )}
      {children}
    </section>
  )
}
export function Inspector({
  title,
  tag,
  children,
  footer,
  className = '',
}: PanelProps & { tag?: React.ReactNode; footer?: React.ReactNode }) {
  const { setDrawer } = useWorkspace()
  return (
    <aside className={'inspector ' + className}>
      <header>
        <h2>{$t(title)}</h2>
        {$t(tag)}
        <IconBtn
          label={msgText('workshop.collapseInspector')}
          className="closeSide"
          icon={PanelRightClose}
          onClick={() => setDrawer('')}
        />
      </header>
      <div className="inspectBody">{children}</div>
      {footer && <footer>{$t(footer)}</footer>}
    </aside>
  )
}
export function Next({ to, label }: { to?: string; label?: string }) {
  const { tab, policy, go } = useWorkspace()
  const next = policy.stages[policy.stages.findIndex((x) => x[0] === tab) + 1]
  return (
    <Button block kind="primary" onClick={() => go(to || next?.[0] || 'release')}>
      {$t(label || msgText('workshop.continueToStep', next?.[1] || msgText('workshop.delivery')))}
      <ArrowRight size={16} />
    </Button>
  )
}
export function Issues({
  stage,
  max = 6,
  onFix,
}: {
  stage?: string
  max?: number
  onFix?: (issue: AuditIssue) => void
}) {
  const {
    snap: { audit },
    tab,
    go,
  } = useDesk()
  const messages = audit.issues.filter((i) => i.stage === (stage || tab))
  const [all, setAll] = useState(false)
  return !messages.length ? (
    <Note type="ok">{msgText('workshop.theCheckForThisStepHasPassed')}</Note>
  ) : (
    <div className="issueList">
      {messages.slice(0, all ? 120 : max).map((m, i) => (
        <button key={i} type="button" onClick={() => (onFix ? onFix(m) : go(m.stage, m.target))}>
          <span />
          {$t(m.message)}
          <ChevronRight size={14} />
        </button>
      ))}
      {messages.length > max && (
        <button className="link" onClick={() => setAll(!all)}>
          {all ? msgText('builder.collapse') : msgText('workshop.showMore', messages.length - max)}
        </button>
      )}
    </div>
  )
}
export function Empty({
  title,
  desc,
  icon: Icon = FileText,
  children,
}: PanelProps & { desc?: React.ReactNode; icon?: LucideIcon }) {
  return (
    <div className="empty">
      <Icon size={32} strokeWidth={1.45} />
      <h2>{$t(title)}</h2>
      <p>{$t(desc)}</p>
      <div className="actions">{children}</div>
    </div>
  )
}
export function Thumb({ s }: { s: Source }) {
  const { doc } = useDesk()
  const icons: Record<string, LucideIcon> = { image: FileImage, board: CircuitBoard, report: FileDigit }
  const I = icons[s.format] || FileText
  return s.format === 'image' ? (
    <img className="refThumb" loading="lazy" alt="" src={docImage(doc.id, s.id)} />
  ) : (
    <span className={'refThumb file ' + s.format}>
      <I size={21} />
    </span>
  )
}
export const caption = (table: Record<string, string>, key: string) => table[key] ?? key
export function ShortSource({ s, action }: { s?: Source; action?: () => void }) {
  const { go, policy } = useWorkspace()
  return s ? (
    <button type="button" className="shortSource" onClick={action || (() => go('sources', s.id))}>
      <Thumb s={s} />
      <div>
        <b>{$t(s.label)}</b>
        <small>
          {$t(caption(policy.owners, s.owner))} · {$t(caption(policy.roles, s.role))}
        </small>
      </div>
      <ChevronRight size={15} />
    </button>
  ) : null
}
export function Queue({
  items,
  select,
  active,
}: {
  items: Source[]
  active?: string
  select: (id: string) => void
}) {
  return (
    <div className="queue">
      {items.map((s) => (
        <button title={$t(s.label)} key={s.id} aria-pressed={active === s.id} onClick={() => select(s.id)}>
          <Thumb s={s} />
          <small>{$t(s.label)}</small>
        </button>
      ))}
    </div>
  )
}
export function useLoad<T>(fn: (signal: AbortSignal) => T | Promise<T>, keys: React.DependencyList) {
  const [out, set] = useState<{ pending: boolean; value?: T; error?: string }>({ pending: true })
  useEffect(() => {
    let mounted = true
    const ctl = new AbortController()
    set({ pending: true })
    Promise.resolve()
      .then(() => fn(ctl.signal))
      .then((value) => {
        if (mounted) set({ value, pending: false })
      })
      .catch((err: unknown) => {
        if (mounted) set({ error: errorMessage(err), pending: false })
      })
    return () => {
      mounted = false
      ctl.abort()
    }
  }, keys)
  return out
}
