import { z } from 'zod'

// Decode the subset of each public tool reply that these tests inspect.
// Keep extra fields so the tests can detect leaked private properties.
const str = z.string(),
  num = z.number(),
  flag = z.boolean(),
  numbers = z.array(num)
const source = z.looseObject({
  id: str,
  view: str.optional(),
  parent: z.object({ source: str, page: num }).optional(),
})
const scope = z.looseObject({
  tier: str.optional(),
  eligible: flag.optional(),
  labelFact: str.optional(),
  labelSource: str.optional(),
  linkage: str.optional(),
  parent: str.optional(),
  sampleVerified: flag.optional(),
  item: str.optional(),
  photo: num.optional(),
})
const unchanged = flag.optional()
const board = z.looseObject({ board: z.object({ mode: str }) })
const measurement = z.looseObject({ ok: flag, px: numbers.optional(), radius: num.optional() })
const fact = z.looseObject({
  id: str,
  level: str,
  value: str,
  quote: str,
  status: str,
  source: str,
  box: numbers.optional(),
  region: str.optional(),
  locator: z.object({ source: str, box: numbers, page: num }).optional(),
})
const image = z.instanceof(Buffer)
export const responses = {
  evidence_board_absent: board,
  evidence_board_bind: board,
  evidence_board_identity: z.looseObject({ unchanged }),
  evidence_capture: z.looseObject({
    source,
    scope,
    confirmed: flag.optional(),
    fromPreview: flag.optional(),
    skuOrName: flag.optional(),
    quarantine: str.optional(),
    rev: num.optional(),
  }),
  evidence_dimensions: z.looseObject({ unchanged }),
  evidence_drawing: z.looseObject({ source, duplicate: flag.optional() }),
  evidence_explore: z.looseObject({
    skuOrName: flag.optional(),
    snapshotSeconds: num,
    excerpt: z.object({ text: str, match: flag.optional() }).optional(),
    total: num.optional(),
  }),
  evidence_frame_note: z.object({ identity: z.object({ dimensionNote: str }) }),
  evidence_gallery: z.looseObject({
    sheet: str.optional(),
    image: image.optional(),
    candidates: z.array(z.object({ usable: flag })).optional(),
    saved: z.array(z.object({ duplicate: flag.optional() })).optional(),
  }),
  evidence_nominate: z.looseObject({
    candidate: str,
    quote: str.optional(),
    value: str.optional(),
    unchanged,
  }),
  evidence_reading: z.looseObject({
    raster: str.optional(),
    rows: z.array(
      z.looseObject({
        candidate: str.optional(),
        value: str.optional(),
        region: str.optional(),
        failed: flag.optional(),
        unchanged,
      }),
    ),
  }),
  evidence_register: z.looseObject({
    pass: flag,
    committed: flag,
    maxCheck: num.nullish(),
    unchanged,
    mirrored: flag.optional(),
    limits: z.object({ independentMM: num }).optional(),
    measured: z.array(measurement),
    points: z.array(z.object({ px: numbers })).optional(),
    residuals: z.array(z.object({ mm: num })).optional(),
  }),
  evidence_resolve: z.looseObject({ level: str, status: str, id: str }),
  evidence_sheet: z.looseObject({
    written: num,
    failed: num,
    rev: num,
    rows: z.array(
      z.looseObject({
        index: num,
        ok: flag,
        candidate: str.optional(),
        value: str.optional(),
        quote: str.optional(),
        level: str.optional(),
      }),
    ),
  }),
  evidence_status: z.looseObject({ ok: flag }),
  ref_alignment: z.looseObject({
    registered: flag,
    mm: z.array(numbers).optional(),
    px: z.array(numbers).optional(),
    scale: z.object({ mmPerPixel: num, measuredMM: num.optional(), deltaMM: num.optional() }).optional(),
  }),
  ref_board: z.looseObject({
    bound: flag,
    compatible: flag,
    pinCount: num.optional(),
    total: num.optional(),
  }),
  ref_facts: z.looseObject({ items: z.array(fact), total: num }),
  ref_image: z.looseObject({
    size: numbers,
    display: numbers,
    gridStep: num.optional(),
    image,
    pixelMap: z.unknown(),
  }),
  ref_links: z.looseObject({ links: z.array(z.object({ url: str })) }),
  ref_measure: z.looseObject({ measured: num, results: z.array(measurement) }),
  ref_overview: z.looseObject({ identity: z.object({ width: num }), datums: z.array(z.object({ id: str })) }),
  ref_text: z.looseObject({
    qvl: z.array(z.object({ text: str })).optional(),
    scope: scope.optional(),
    text: str.optional(),
    skuOrName: flag.optional(),
    hits: z.array(z.object({ page: num })).optional(),
  }),
}
