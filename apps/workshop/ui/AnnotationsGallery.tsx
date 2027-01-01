import type { AnnotationData, Photo, Marker } from './AnnotationMap.ts'
import type { PlaneApi } from './Canvas.tsx'
interface DeckProps {
  doc: Project
  data: AnnotationData
  images: Photo[]
  photo: Photo
  other?: Photo | null
  active?: Marker
  pick: (photo?: Photo) => void
  compare: (photo: Photo | null) => void
}
interface StageProps {
  doc: Project
  data: AnnotationData
  photo: Photo
  secondary?: boolean
  paired: boolean
  rows: Marker[]
  selection?: Marker
  pick: (q: Marker | undefined, options: { here: boolean }) => void
  inspect: (photo: Photo) => void
  focus: { id: string } | null
  hidden: boolean
  other?: React.ReactNode
  swap?: () => void
  back?: () => void
  plane: React.RefObject<PlaneApi | null>
}
import type { Project } from '../engine/project-types.ts'
import { $t, msgText } from '@partscope/i18n'
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  FileImage,
  LocateFixed,
  ArrowLeftRight,
  X,
  PanelBottomClose,
  PanelBottomOpen,
  Link2,
} from 'lucide-react'
import { IconBtn, Button, Spinner } from './common'
import { Plane, useBitmap } from './Canvas'
import { docImage } from './api'
import { donorPhoto, faceName, focusBox, nearest, paintAnnotations } from './AnnotationMap'
import css from './AnnotationsGallery.css?inline'

export const GalleryStyle = () => <style>{css}</style>
const categories: Record<string, string> = {
  all: '全部',
  front: '正面',
  back: '背面',
  teardown: '拆解',
  detail: '局部',
  photo: '实拍',
  other: '其他',
  related: '有关联',
}
export const basisName = (mode: string) =>
  (
    ({
      native: '原始标注',
      projection: '配准投影',
      measurement: '独立量测',
      reference: '仅供参考',
    }) as Record<string, string>
  )[mode || ''] || '仅供参考'
export const viewName = (s: Photo) =>
  (
    ({
      front: '正面',
      back: '背面',
      side: '侧面',
      angle: '斜视',
      bare: '拆解',
      detail: '局部',
      drawing: '图纸',
      other: '其他',
    }) as Record<string, string>
  )[s?.view || ''] || faceName(s?.side)
const imageURL = (doc: Project, data: AnnotationData, s: Photo, thumb = false) =>
  data.kind === 'donor'
    ? donorPhoto(data, s)
    : docImage(doc.id, s.id) +
      (s.display
        ? '?hash=' + encodeURIComponent(s.display) + '&original=' + encodeURIComponent(s.hash)
        : '?v=' + s.hash) +
      (thumb && s.thumb ? '&thumb=1' : '')
const counter = (n: unknown) => String(n).padStart(2, '0')
const progress = (s: Photo) =>
  s.photoLabel ||
  (
    {
      registered: '已配准',
      projection: '同片复投',
      measured: '已测',
      review: '待复核',
      recheck: '待重审',
      pending: '待测',
      deferred: '缺证待补',
    } as Record<string, string>
  )[s.photoState || '']
const photoTitle = (s: Photo, mode: string) =>
  [s.label, basisName(mode), progress(s), s.recheckCount && s.recheckCount + ' 条待重审', s.viewNote]
    .filter(Boolean)
    .join(' · ')

export function compareCandidate(images: Photo[], photo: Photo | undefined, active: Marker | undefined) {
  const rest = images.filter((s) => s.id !== photo?.id)
  const score = (s: Photo) =>
    (active && s.index.has(active.key) ? 100 : 0) +
    (s.index.size ? 15 : 0) +
    (s.side === photo?.side ? 8 : 0) +
    (s.mode === 'measurement' ? 5 : 0) +
    (s.tags.includes('detail') ? 2 : 0)
  return rest.sort((a, b) => score(b) - score(a))[0]
}
export function PhotoDeck({ doc, data, images, photo, other, active, pick, compare }: DeckProps) {
  const [filter, setFilter] = useState('all'),
    [capacity, items] = useState(4)
  const [showing, show] = useState<null | number>(null),
    [collapsed, collapse] = useState(false)
  const [phase, setPhase] = useState('')
  const track = useRef<HTMLDivElement>(null)
  const key = active?.key
  const { options, pages, status } = useMemo(() => {
    const status = new Map<string, { name: string; items: Photo[] }>()
    for (const s of images) {
      const name = progress(s)
      if (!name || !s.photoState) continue
      const group = status.get(s.photoState)
      if (group) group.items.push(s)
      else status.set(s.photoState, { name, items: [s] })
    }
    const pictures = status.get(phase)?.items || images
    const pages: Record<string, Photo[]> = { all: pictures }
    for (const group of Object.keys(categories)) {
      if (group === 'all') continue
      const set = pictures.filter((s) =>
        group === 'related' ? key && s.index.has(key) : s.tags.includes(group),
      )
      if (set.length) pages[group] = set
    }
    const options = Object.entries(pages).map(([k, a]) => ({ k, n: a.length }))
    return { options, pages, status }
  }, [images, key, phase])
  const tag = pages[filter] ? filter : 'all'
  const set = pages[tag] || images,
    index = set.indexOf(photo)
  const groupSize = Math.min(capacity, Math.max(1, set.length))
  const count = Math.ceil(set.length / groupSize),
    current = index < 0 ? 0 : Math.floor(index / groupSize)
  const page = showing == null ? current : Math.max(0, Math.min(showing, count - 1))
  const slice = set.slice(page * groupSize, (page + 1) * groupSize)
  useLayoutEffect(() => {
    const el = track.current
    if (!el) return
    const size = () =>
      items(Math.max(2, Math.min(9, Math.floor((el.clientWidth + 8) / (el.clientWidth < 400 ? 90 : 110)))))
    size()
    const ro = new ResizeObserver(size)
    ro.observe(el)
    return () => ro.disconnect()
  }, [collapsed])
  useEffect(() => {
    show(null)
  }, [photo?.id, capacity])
  useEffect(() => {
    if (index < 0) {
      setFilter('all')
      show(null)
    }
    if (phase && photo?.photoState !== phase) setPhase('')
  }, [photo?.id, photo?.photoState])
  function statusFilter(state: string) {
    setPhase(state)
    show(null)
    setFilter('all')
    const list = status.get(state)?.items || images
    if (!list.includes(photo)) pick(list.find((s) => key && s.index.has(key)) || list[0])
  }
  useEffect(() => {
    if (!pages[filter]) setFilter('all')
  }, [pages, filter])
  function apply(k: string) {
    setFilter(k)
    show(null)
    const list = pages[k] || images
    if (!list.includes(photo)) pick(list.find((s) => key && s.index.has(key)) || list[0])
  }
  function step(dir: number) {
    if (!set.length) return
    const next = (index + (index < 0 && dir < 0 ? 1 : 0) + dir + set.length) % set.length
    pick(set[next])
    show(null)
  }
  return (
    <section
      className={'annDeck' + (collapsed ? ' shut' : '')}
      aria-label={msgText('workshop.photoBrowsing')}
    >
      <header>
        <div className="annTags" role="group" aria-label={msgText('workshop.filterPhotos')}>
          {options.map(({ k, n }) => (
            <button type="button" key={k} aria-pressed={k === tag} onClick={() => apply(k)}>
              {k === 'related' && <Link2 size={12} />}
              {$t(categories[k])} <span>{n}</span>
            </button>
          ))}
        </div>
        <div className="annFilmSteps">
          {!!status.size && (
            <select
              className="annProgress"
              aria-label={msgText('workshop.filterByWorkshopProgress')}
              title={msgText('workshop.filterByWorkshopProgress')}
              value={phase}
              onChange={(e) => statusFilter(e.target.value)}
            >
              <option value="">
                {msgText('workshop.allProgress')} {images.length}
              </option>
              {[...status].map(([k, { name, items }]) => (
                <option key={k} value={k}>
                  {$t(name)} · {items.length}
                </option>
              ))}
            </select>
          )}
          <IconBtn
            label={msgText('workshop.previousPhoto')}
            icon={ChevronLeft}
            disabled={set.length < 2}
            onClick={() => step(-1)}
          />
          <span aria-live="polite">
            {$t(counter(index + 1))} / {$t(counter(set.length))}
          </span>
          <IconBtn
            label={msgText('workshop.nextPhoto')}
            icon={ChevronRight}
            disabled={set.length < 2}
            onClick={() => step(1)}
          />
          <IconBtn
            label={collapsed ? msgText('workshop.expandThumbnail') : msgText('workshop.collapseThumbnail')}
            icon={collapsed ? PanelBottomOpen : PanelBottomClose}
            onClick={() => collapse((v) => !v)}
          />
        </div>
      </header>
      {!collapsed && (
        <div className="annFilm">
          {count > 1 && (
            <IconBtn
              label={msgText('workshop.previousPhoto2')}
              icon={ChevronLeft}
              disabled={page === 0}
              onClick={() => show(page - 1)}
            />
          )}
          <div
            ref={track}
            className="annTrack"
            style={{ '--per': capacity } as React.CSSProperties}
            role="group"
            aria-label={msgText('workshop.photoThumbnail')}
          >
            {slice.map((s) => {
              const selected = s === photo,
                comparison = s === other,
                hit = key && s.index.has(key)
              const mode = (hit && s.index.get(key)?.mode) || s.mode
              return (
                <div
                  key={s.id}
                  className="annTile"
                  data-sel={selected ? 'main' : comparison ? 'compare' : undefined}
                >
                  <button
                    type="button"
                    className="annChoose"
                    title={$t(photoTitle(s, mode))}
                    data-progress={s.photoState}
                    aria-label={msgText('workshop.viewPhoto2', s.label)}
                    data-photo={s.id}
                    aria-pressed={selected}
                    onClick={() => {
                      pick(s)
                      show(null)
                    }}
                  >
                    <img
                      loading="lazy"
                      decoding="async"
                      alt=""
                      draggable="false"
                      src={imageURL(doc, data, s, true)}
                    />
                    <span>
                      <b>{$t(viewName(s))}</b>
                      {s.index.size ? (
                        <em>
                          {$t(s.index.size)} {msgText('workshop.point')}
                        </em>
                      ) : (
                        <em>{$t(progress(s) || msgText('workshop.reference2'))}</em>
                      )}
                    </span>
                    {(selected || comparison) && <small>{selected ? 'A' : 'B'}</small>}
                    {hit && (
                      <i title={msgText('workshop.thereIsCurrentPartRecord')}>
                        <LocateFixed size={13} />
                      </i>
                    )}
                  </button>
                  {!selected && (
                    <IconBtn
                      icon={comparison ? X : Columns2}
                      label={
                        (comparison
                          ? msgText('workshop.removeReferencePrefix')
                          : msgText('workshop.chooseReferencePrefix')) + s.label
                      }
                      className="annPin"
                      onClick={() => compare(comparison ? null : s)}
                    />
                  )}
                </div>
              )
            })}
          </div>
          {count > 1 && (
            <IconBtn
              label={msgText('workshop.nextGroupOfPhotos')}
              icon={ChevronRight}
              disabled={page === count - 1}
              onClick={() => show(page + 1)}
            />
          )}
        </div>
      )}
    </section>
  )
}

export function PhotoStage({
  doc,
  data,
  photo,
  secondary = false,
  paired,
  rows,
  selection,
  pick,
  inspect,
  focus,
  hidden,
  other,
  swap,
  back,
  plane,
}: StageProps) {
  const url = imageURL(doc, data, photo)
  const { img, pending, error } = useBitmap(url)
  const mark = selection && rows.find((r) => r.key === selection.key)
  const mode = mark?.mode || photo.mode
  const isRef = mode === 'reference'
  const position = secondary ? 'B' : 'A'
  const currentSide = faceName(photo.side),
    pane = useRef<HTMLDivElement>(null)
  const hasImage = !!img && img.naturalWidth === photo.width && img.naturalHeight === photo.height
  useEffect(() => {
    if (!pane.current || !hasImage || !mark || !focus || focus.id !== mark.key) return
    let token: number
    const frame = () => {
      cancelAnimationFrame(token)
      token = requestAnimationFrame(() => plane.current?.fit(focusBox(photo, mark), paired ? 16 : 24))
    }
    const ro = new ResizeObserver(frame)
    ro.observe(pane.current)
    frame()
    return () => {
      ro.disconnect()
      cancelAnimationFrame(token)
    }
  }, [hasImage, img, focus, mark?.key, photo.id, paired, mark?.px[0], mark?.px[1]])
  return (
    <div
      ref={pane}
      className={'annPane' + (paired ? ' annPaired' : '')}
      data-pane={position}
      data-evidence={mode}
    >
      <Plane
        ref={plane}
        resetKey={photo.id}
        label={msgText(
          'workshop.pairImageControls',
          paired ? position + ' ' : '',
          currentSide,
          basisName(mode),
        )}
        rect={{ x: 0, y: 0, w: photo.width, h: photo.height }}
        pad={paired ? 26 : 38}
        mode="move"
        onTap={(point, scale, e) => {
          if (hasImage && !hidden && !isRef)
            pick(nearest(rows, point, scale, e.pointerType === 'touch' ? 18 : 10), { here: true })
        }}
        draw={(c, v) => paintAnnotations(c, v, hasImage ? img : undefined, rows, mark, hidden || isRef)}
      >
        {pending && (
          <div className="annOverlay">
            <Spinner>{msgText('workshop.readOriginalPhoto')}</Spinner>
          </div>
        )}
        {(error || (img && !hasImage)) && (
          <div className="annOverlay">
            <Button onClick={() => inspect(photo)}>
              {msgText('workshop.verifyOriginalPhotoWithResolution')}
            </Button>
          </div>
        )}
        {hasImage && (
          <div className="annRibbon">
            <button type="button" onClick={() => inspect(photo)} title={$t(photoTitle(photo, mode))}>
              {paired ? <b>{$t(position)}</b> : <FileImage size={14} />}
              <span>{$t(photo.label)}</span>
              <small>
                {$t(basisName(mode))}
                {$t(isRef && progress(photo) ? ' · ' + progress(photo) : '')}
              </small>
            </button>
            {$t(
              secondary ? (
                <IconBtn
                  icon={ArrowLeftRight}
                  label={msgText('workshop.swapMainImageWithReferenceImage')}
                  onClick={swap}
                />
              ) : (
                other
              ),
            )}
          </div>
        )}
        {hasImage && !!mark && !hidden && (
          <button
            className="annLocator"
            onClick={() => pick(mark, { here: true })}
            title={msgText('workshop.positionSelectMarked')}
          >
            <LocateFixed size={14} />
            {mark.id}
          </button>
        )}
        {hasImage && !!selection && !mark && !hidden && secondary && (
          <span className="annReturn annNoLocation">
            {msgText('workshop.referenceImageDoesNotLocateThisItem')}
          </span>
        )}
        {hasImage && !!selection && !mark && !hidden && !secondary && (
          <button
            type="button"
            className="annReturn"
            onClick={back}
            title={msgText('workshop.returnTheOriginalImageWithThisItem')}
          >
            <LocateFixed size={14} />
            <span>{msgText('workshop.noCorrespondingPointInThisImage')}</span>
            {msgText('workshop.returnOriginalAnnotation')}
          </button>
        )}
      </Plane>
    </div>
  )
}
