import type { Diagram } from './routes.ts'
import { $t, msgText } from '@partscope/i18n'
import { useId } from 'react'
import { highlightRoute, routePath } from './routes.ts'

const marks: Record<string, string> = {
  ac: 'M1 12 Q5 -3 10 12T19 12T28 12T37 12',
  filter:
    'M1 8 H6 C6 -1 13 -1 13 8 C13 -1 20 -1 20 8 C20 -1 27 -1 27 8 H37 M1 19 H37 M30 8 V12 M26 12H34 M26 15H34 M30 15V19',
  rectify: 'M4 12 19 1 34 12 19 23Z M0 12H4 M34 12H38 M13 8V16L23 12Z M23 8V16 M23 12H28',
  pfc: 'M1 6H5 C5 -2 12 -2 12 6 C12 -2 19 -2 19 6 H24 L24 2 32 6 24 10 24 6 M32 2V10 M32 6H37 M21 6V11 M18 18L21 11 M21 18V22 M1 22H37',
  bulk: 'M3 1H35 M19 1V9 M7 9H31 M7 14H31 M19 14V22 M3 22H35 M28 4H34 M31 1V7',
  llc: 'M0 12H3 C3 2 10 2 10 12 C10 2 17 2 17 12H21 M21 4V20 M25 4V20 M25 12H38 M29 12V16Q35 17 29 20V22',
  switch: 'M1 6H10V12 M10 20V15 L16 7 M10 20H30V13 M30 4V9 L24 17 M30 4H37 M20 2V22',
  isolate:
    'M2 2H8 C17 2 17 9 8 9 C17 9 17 16 8 16 C17 16 17 22 8 22H2 M18 1V23 M21 1V23 M37 2H31 C22 2 22 9 31 9 C22 9 22 16 31 16 C22 16 22 22 31 22H37',
  sync: 'M0 16H8L8 6 22 16 8 22 8 16 M23 6V22 M23 16H37 M5 15V2H27V15',
  bus: 'M0 12H38 M4 8V16 M34 8V16 M10 5H18 M24 2 V8 M21 5H27 M10 19H27',
  low: 'M1 4H12V12H25V20H37 M27 14 L35 14 35 6 M27 14L36 5',
  outputs: 'M3 3H34V21H3Z M8 8H12V11H8Z M17 8H21V11H17Z M26 8H30V11H26Z M8 15H12 M17 15H21 M26 15H30',
  sb: 'M17 1L9 13H18L16 23 29 9H20L23 1Z',
  control:
    'M10 3H28V21H10Z M5 7H10M5 12H10M5 17H10 M28 7H33M28 12H33M28 17H33 M14 0V3M19 0V3M24 0V3 M14 21V24M19 21V24M24 21V24 M14 15L18 9 21 13 24 9',
  fan: 'M19 9A3 3 0 1 0 19 15A3 3 0 1 0 19 9 M18 9Q10 -3 22 2L21 9 M22 11Q34 2 30 15L22 14 M20 15Q28 27 16 22L17 15 M16 13Q3 21 9 9L16 10',
}
const tint: Record<string, string> = {
  primary: '#f6b776',
  secondary: '#62e3cd',
  aux: '#b49cff',
  signal: '#82baff',
}
const anchorText: [number, number, string, string][] = [
  [16, 25, '01   输入与功率变换', 'primary'],
  [213, 218, '02   次级与输出', 'secondary'],
  [919, 216, '隔离区', 'primary'],
  [16, 389, '03   待机', 'aux'],
  [492, 394, '04   控制与散热', 'signal'],
]
// The blocks are 146 viewBox units wide. Measure the translated label in
// the diagram's font, then pick a balanced word boundary for long labels.
let metrics: null | CanvasRenderingContext2D
function blockText(label: string, phone: boolean | undefined) {
  if (!metrics && typeof document !== 'undefined') {
    metrics = document.createElement('canvas').getContext('2d')
    if (metrics) metrics.font = '600 100px Inter, "Microsoft YaHei UI", sans-serif'
  }
  const width = (text: string) =>
    metrics
      ? metrics.measureText(text).width / 100
      : Array.from(text).reduce((v, c) => v + (c.charCodeAt(0) < 128 ? 0.61 : 1), 0)
  const size = phone ? 19 : 17
  let lines = [label],
    measure = width(label)
  if (measure * size > 132) {
    for (const match of label.matchAll(/\s+·\s+|\s+/g)) {
      const i = match.index,
        left = label.slice(0, i),
        right = label.slice(i + match[0].length)
      if (!left || !right || (/^[VWA]\b/.test(right) && /\d$/.test(left))) continue
      const span = Math.max(width(left), width(right))
      if (span < measure) {
        lines = [left, right]
        measure = span
      }
    }
  }
  const font = Math.max(
    12,
    Math.min(lines.length === 2 ? 17 : size, Math.floor(1280 / Math.max(measure, 1)) / 10),
  )
  return lines.map((line, i) => (
    <text
      key={i}
      className="blockText"
      textAnchor="middle"
      y={lines.length === 1 ? 23 : 12 + font * 1.1 * i}
      fill="#e0ebf2"
      fontSize={font}
      textLength={width(line) * font > 130 ? 130 : undefined}
      lengthAdjust="spacingAndGlyphs"
      fontWeight="580"
    >
      {line}
    </text>
  ))
}
export function PowerCircuit({
  graph,
  selected,
  focus,
  compact = false,
}: {
  graph: Diagram
  selected: string
  focus: (id: string) => void
  compact?: boolean
}) {
  const uid = useId().replace(/[^a-z0-9]/gi, '')
  const { nodes, links } = graph
  const lit = highlightRoute(graph, selected)
  const linked = (a: string, b: string) => links.some((l) => l.from === a && l.to === b)
  const nodeAt = (id: string) => nodes.find((n) => n.id === id)
  const label = graph.id === 'unit' ? '电源功能架构图' : graph.name + '原理框图'
  return (
    <svg
      className="powerCircuit"
      data-layout={graph.id}
      viewBox={'0 0 ' + (graph.width || 1124) + ' ' + (graph.height || 448)}
      role={compact ? 'img' : 'group'}
      aria-label={$t(label)}
    >
      <defs>
        {Object.entries(tint).map(([key, color]) => (
          <marker
            key={key}
            id={uid + key}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="5.3"
            markerHeight="5.3"
            orient="auto-start-reverse"
          >
            <path fill={color} d="M0 0 L10 5 0 10 2 5Z" />
          </marker>
        ))}
      </defs>
      {graph.native && (
        <>
          {anchorText.map(([x, y, t, k]) => (
            <text x={x} y={y} key={t} fontSize="15" fontWeight="540" fill={tint[k]}>
              {$t(t)}
            </text>
          ))}
          {linked('isolate', 'sync') && (
            <>
              <path
                d="M822 218V233 M829 218V233 M822 262V331 M829 262V331"
                strokeDasharray="4 5"
                stroke="#79a4b3"
                opacity=".76"
              />
              <text x="825" y="253" textAnchor="middle" fontSize="14" fill="#a8bdca">
                {msgText('atlas.hfPowerTransfer')}
              </text>
            </>
          )}
          {linked('bus', 'outputs') && (
            <text x="274" y="180" fontSize="14" fill={tint.secondary}>
              +12 V
            </text>
          )}
          {linked('sb', 'outputs') && (
            <text x="106" y="354" fontSize="14" fill={tint.aux}>
              +5 VSB
            </text>
          )}
          {linked('control', 'llc') && (
            <text x={linked('bus', 'fan') ? 935 : 715} y="357" fontSize="14" fill={tint.signal}>
              {msgText('atlas.controlSignal2')}
            </text>
          )}
          {links.some((l) => l.to === 'sb') && (
            <text x="198" y="420" fontSize="14" fill={tint.aux}>
              {msgText('atlas.standbyInputDiagram')}
            </text>
          )}
        </>
      )}
      {links
        .slice()
        .sort((a, b) => Number(lit.links.has(a)) - Number(lit.links.has(b)))
        .map((l, i) => {
          const d = routePath(graph, l),
            kind = l.tone || (l.kind === 'control' ? 'signal' : nodeAt(l.to)?.tone || 'primary')
          const inferred =
            graph.id === 'unit' &&
            (l.grade === 'inferred' || (!l.grade && (l.to === 'sb' || l.to === 'control')))
          return (
            <g key={i} opacity={lit.links.has(l) ? 1 : 0.19} data-line={l.from + '-' + l.to}>
              <title>
                {$t(nodeAt(l.from)?.label)} → {$t(nodeAt(l.to)?.label)} {$t(l.label)}
              </title>
              <path d={d} fill="none" stroke="#101920" strokeWidth={7} />
              <path
                d={d}
                fill="none"
                stroke={tint[kind]}
                strokeWidth={2.3}
                strokeLinejoin="round"
                strokeDasharray={l.kind === 'control' ? '6 5' : inferred ? '2 4' : undefined}
                markerEnd={'url(#' + uid + kind + ')'}
              />
            </g>
          )
        })}
      {nodes.map((n, i) => {
        const active = n.id === selected
        const color = tint[n.tone]
        const name = $t(n.label || n.id)
        return (
          <g
            transform={'translate(' + n.x + ' ' + n.y + ')'}
            key={n.id}
            className="stageBlock"
            style={{ '--beam': color }}
            data-node={n.id}
            data-lit={lit.ids.has(n.id)}
            aria-label={name}
            role={compact ? undefined : 'button'}
            aria-pressed={compact ? undefined : active}
            tabIndex={compact ? undefined : 0}
            onClick={() => focus(n.id)}
            onKeyDown={(e) => {
              if (['Enter', ' '].includes(e.key)) {
                e.preventDefault()
                focus(n.id)
              }
            }}
          >
            <rect x="-73" y="-43" width="146" height="86" rx="9" />
            <text fontFamily="ui-monospace,Consolas,monospace" x="-61" y="-20" fontSize="13" fill={color}>
              {$t(String(i + 1).padStart(2, '0'))}
            </text>
            <path
              transform="translate(-19 -34)"
              d={marks[n.icon] || marks.control}
              fill="none"
              stroke={color}
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {blockText(name, graph.phone)}
          </g>
        )
      })}
    </svg>
  )
}
