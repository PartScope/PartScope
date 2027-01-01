import type { Pair, AtlasAssembly } from '@partscope/fit/types'
import { $t, msgText } from '@partscope/i18n'
import './contact-faces.css'

import { isRecord } from '../../platform/products.ts'

export type ContactSide = 'front' | 'back'
type Face = { count: number; depth: Pair; visible: Pair }
export interface ContactGauge {
  type: string
  pitch: number
  stagger: number
  contacts: number
  faces: Record<ContactSide, Face>
}
const range = (v: unknown): v is Pair => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)
const face = (v: unknown): v is Face =>
  isRecord(v) && typeof v.count === 'number' && range(v.depth) && range(v.visible)
export function isContactGauge(g: unknown): g is ContactGauge {
  return (
    isRecord(g) &&
    (g.type === 'm2-m' || g.type === 'm2-bm') &&
    typeof g.pitch === 'number' &&
    typeof g.stagger === 'number' &&
    isRecord(g.faces) &&
    face(g.faces.front) &&
    face(g.faces.back) &&
    g.faces.front.count + g.faces.back.count === g.contacts
  )
}
export const contactGauge = (assembly?: Pick<AtlasAssembly, 'receipt'>) =>
  assembly?.receipt?.gauges?.find(isContactGauge)
const mm = (n: number) => n.toFixed(2)
const dim = ([lo, hi]: Pair) => (mm(lo) === mm(hi) ? mm(lo) : mm(lo) + '–' + mm(hi))
export function ContactFaces({
  gauge,
  face,
  onFace,
}: {
  gauge: ContactGauge
  face: ContactSide
  onFace: (key: ContactSide) => void
}) {
  const current = gauge.faces[face]
  return (
    <div className="contactFaces">
      <div role="group" aria-label={msgText('atlas.toggleEdgeConnectorDetail')}>
        {(['front', 'back'] as const).map((key) => {
          const title = key === 'front' ? msgText('atlas.front') : msgText('builder.back')
          return (
            <button
              type="button"
              key={key}
              aria-pressed={key === face}
              aria-label={msgText('phrases.contact', title)}
              onClick={() => onFace(key)}
            >
              <span>{$t(title)}</span>
              <b>
                {$t(gauge.faces[key].count)} {msgText('atlas.contacts')}
              </b>
            </button>
          )
        })}
      </div>
      <div aria-live="polite" className="contactDims">
        <span>
          {msgText('atlas.boardEdgeToInnerEnd')} <b>{$t(dim(current.depth))} mm</b>
        </span>
        <span>
          {msgText('atlas.visiblePlating')} <b>{$t(dim(current.visible))} mm</b>
        </span>
        <div
          style={{
            display: 'flex',
            flexBasis: '100%',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <span>{face === 'front' ? msgText('atlas.oddPins') : msgText('atlas.evenPins')}</span>
          {gauge.type === 'm2-bm' && (
            <span>
              {msgText('atlas.bKey')} <b>12–19</b>
            </span>
          )}
          <span>
            {msgText('atlas.mKey')} <b>59–66</b>
          </span>
        </div>
      </div>
    </div>
  )
}
