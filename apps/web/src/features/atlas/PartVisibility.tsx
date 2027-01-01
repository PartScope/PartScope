import type { IndexedProduct } from '../../platform/products.ts'
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Eye, EyeOff, Search, X } from 'lucide-react'
import { $t, msgText } from '@partscope/i18n'
import './part-visibility.css'

export type PartVisibility = ReturnType<typeof usePartVisibility>
const empty: number[] = []
const intersects = (a: number[], b: number[]) => a.some((i) => b.includes(i))

// User choices belong to the current model revision, not the camera pose,
// the URL or the builder. Keep view presets and temporary cutaways out of the list.
export function usePartVisibility(
  p: IndexedProduct,
  selected: number,
  setSelected: (i: number) => void,
  caseLayout: { blocked: (i: number) => boolean } | null,
) {
  const scope = JSON.stringify([p.id, p._bundle?.version, p.viewerUrl])
  const [state, set] = useState<{ scope: string; groups: number[][]; hidden: number[] } | null>(null)
  const groups = state?.scope === scope ? state.groups : null
  const saved = state?.scope === scope ? state.hidden : empty
  // Restoring user-hidden parts must never reveal an alternative assembly.
  const hidden = useMemo(
    () => (caseLayout ? saved.filter((i) => !caseLayout.blocked(i)) : saved),
    [saved, caseLayout],
  )
  const hiddenSet = useMemo(() => new Set(hidden), [hidden])
  const bind = useCallback(
    (groups: number[][]) => {
      set((old) => ({ scope, groups, hidden: old?.scope === scope ? old.hidden : [] }))
    },
    [scope],
  )
  const members = (i: number) => groups?.[i] || empty
  const canHide = (i: number) => !caseLayout?.blocked(i) && !!members(i).length
  const isHidden = (i: number) => canHide(i) && members(i).every((j) => hiddenSet.has(j))
  const restore = (indices: number[]) =>
    set((s) => (s?.scope === scope ? { ...s, hidden: s.hidden.filter((j) => !indices.includes(j)) } : s))
  const toggle = (i: number) => {
    const targets = members(i)
    if (!targets.length) return
    if (isHidden(i)) {
      restore(targets)
      return
    }
    if (intersects(targets, members(selected))) setSelected(-1)
    set((s) => (s?.scope === scope ? { ...s, hidden: [...new Set([...s.hidden, ...targets])] } : s))
  }
  // A direct navigation to a hidden part must never focus an empty scene.
  useEffect(() => {
    if (isHidden(selected)) restore(members(selected))
  }, [scope, selected, groups])
  const step = (index: number, delta: number) => {
    for (let n = 1; n <= p.parts.length; n++) {
      const next = (index + p.parts.length + n * delta) % p.parts.length
      if (!caseLayout?.blocked(next) && !isHidden(next)) return next
    }
    return -1
  }
  return {
    bind,
    hidden,
    canHide,
    isHidden,
    toggle,
    step,
    restore,
    ready: !!groups?.some((row) => row.length),
    name: (i: number) => $t(p.parts[i]?.[0] || p.parts[i]?.[1] || String(i + 1)),
  }
}

export function PartEye({
  visibility,
  index,
  caption = false,
  onToggle,
}: {
  visibility?: PartVisibility
  index: number
  caption?: boolean
  onToggle?: React.MouseEventHandler<HTMLButtonElement>
}) {
  if (!visibility?.canHide(index)) return null
  const hidden = visibility.isHidden(index)
  const action = hidden ? msgText('shell.show') : msgText('atlas.hide')
  const title = action + ' · ' + visibility.name(index)
  return (
    <button
      type="button"
      className={'partEye' + (caption ? ' partEyeText' : '')}
      data-part-index={index}
      aria-label={title}
      title={title}
      data-hidden={hidden}
      onClick={(e) => {
        visibility.toggle(index)
        onToggle?.(e)
      }}
    >
      {hidden || caption ? <EyeOff /> : <Eye />}
      {caption && action}
    </button>
  )
}

export function HiddenParts({
  visibility,
  selected,
  onOpen,
}: {
  visibility?: PartVisibility
  selected: number
  onOpen: () => void
}) {
  const [open, expand] = useState(false)
  const [query, search] = useState('')
  const button = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLElement>(null),
    id = useId()
  const hidden = visibility?.hidden || empty
  const close = (focus = false) => {
    expand(false)
    search('')
    if (focus) button.current?.focus({ preventScroll: true })
  }
  useEffect(() => {
    if (!open) return
    function outside(e: Event) {
      if (
        e.target instanceof Node &&
        !panel.current?.contains(e.target) &&
        !button.current?.contains(e.target)
      )
        close()
    }
    function key(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      if (query) search('')
      else close(true)
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [open, query])
  useEffect(() => {
    if (open) panel.current?.focus({ preventScroll: true })
  }, [open])
  if (!visibility?.ready) return null
  const shown = hidden
    .slice()
    .reverse()
    .filter((i) => visibility.name(i).toLowerCase().includes(query.trim().toLowerCase()))
  const heading = msgText('atlas.hiddenParts')
  const restore = (i: number, keyboard: boolean) => {
    const position = shown.indexOf(i)
    visibility.restore([i])
    if (hidden.length === 1) close(true)
    else if (keyboard)
      requestAnimationFrame(() => {
        const list = panel.current?.querySelectorAll<HTMLButtonElement>('.hiddenRestore')
        const next =
          list?.[Math.min(position, list.length - 1)] ||
          panel.current?.querySelector('input') ||
          panel.current
        next?.focus({ preventScroll: true })
      })
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        className="hiddenTrigger"
        title={heading}
        aria-label={heading + ' · ' + hidden.length}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        data-active={!!hidden.length}
        onClick={() => {
          if (open) close()
          else {
            onOpen()
            expand(true)
          }
        }}
      >
        <EyeOff />
        <span>{msgText('builder.hidden')}</span>
        <b aria-live="polite">{hidden.length}</b>
      </button>
      {open && (
        <section
          className="hiddenPanel frosted"
          ref={panel}
          id={id}
          tabIndex={-1}
          role="dialog"
          aria-label={heading}
        >
          <header>
            <strong>{heading}</strong>
            <b>{hidden.length}</b>
            <button type="button" aria-label={msgText('builder.off')} onClick={() => close(true)}>
              <X />
            </button>
          </header>
          {visibility.canHide(selected) && (
            <button
              className="hideCurrent"
              type="button"
              onClick={() => {
                visibility.toggle(selected)
                panel.current?.focus()
              }}
            >
              <EyeOff />
              {msgText('atlas.hideSelected')}
              <span>{visibility.name(selected)}</span>
            </button>
          )}
          {hidden.length === 0 ? (
            <p className="emptyHidden">{msgText('atlas.selectAPartAndChooseHideOr')}</p>
          ) : (
            <>
              {(hidden.length >= 8 || query) && (
                <label className="hiddenSearch">
                  <Search />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                    placeholder={msgText('atlas.searchHiddenParts')}
                    aria-label={msgText('atlas.searchHiddenParts')}
                  />
                </label>
              )}
              <ul>
                {shown.map((i) => (
                  <li key={i}>
                    <button
                      type="button"
                      className="hiddenRestore"
                      data-part-index={i}
                      title={msgText('shell.show') + ' · ' + visibility.name(i)}
                      aria-label={msgText('shell.show') + ' · ' + visibility.name(i)}
                      onClick={(e) => restore(i, e.detail === 0)}
                    >
                      <span>{visibility.name(i)}</span>
                      <Eye />
                    </button>
                  </li>
                ))}
                {!shown.length && <li className="emptyHidden">{msgText('atlas.noMatchingParts')}</li>}
              </ul>
              <footer>
                <button
                  type="button"
                  onClick={() => {
                    visibility.restore(hidden)
                    close(true)
                  }}
                >
                  <Eye />
                  {msgText('atlas.showAll')}
                </button>
              </footer>
            </>
          )}
        </section>
      )}
    </>
  )
}
