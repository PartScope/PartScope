import { map3 } from './axes.ts'
import type { ChassisInfo, Triple, CaseProfile } from './types.ts'
// T1 Sandwich V2.1, SilverMix 1.0.2. FormD V8 pp. 11–14 show the reverse
// receiver and slotted clamp. These corrections fit this mesh only.
// The original seat centre falls on the motherboard side of the receiver
// PCB. The fixed card-side registration clears the two ribbon folds and
// rear opening on the FE 5070, FE 5090 and PRO 6000 in 2.25–3.25 slots.
// The solder gap is 0.009 mm. Clamp-to-bracket gaps are 0.066–0.091 mm.
// Keep the daughterboard, fasteners, posts and ribbon on their seats.
const receiver = ['riser-seat', 'riser-catch']
const clamp = ['gpu-clip-short', 'gpu-clip-long', 'gpu-clip-lock']
const fixes: { ids: string[]; offset: Triple }[] = [
  { ids: receiver, offset: [0.1, 0, -3.4] },
  { ids: clamp, offset: [0, 0.091, 0] },
]
const sum = (a: Triple, b: Triple) => map3(a, (n, i) => n + b[i]!)
const tightBracket = Symbol('sandwich-2-slot')

export function sandwichBracketReview(h: ChassisInfo, span: number) {
  return h && tightBracket in h && h[tightBracket] === true && span === 2
}

// Each profile already contains the travel of the spine. Preserve the
// motion of its other owners, including the fixed host end of the riser.
function registeredMoves(profile: Omit<CaseProfile, 'spec'>) {
  const adjusted = new Map(fixes.flatMap(({ ids, offset }) => ids.map((id) => [id, offset])))
  const moves: NonNullable<CaseProfile['moves']> = []
  for (const move of profile.moves || []) {
    const ids = move.ids.filter((id) => !adjusted.has(id))
    if (ids.length) moves.push(ids.length === move.ids.length ? move : { ...move, ids })
    for (const id of move.ids) {
      const offset = adjusted.get(id)
      if (!offset) continue
      moves.push({ ...move, ids: [id], translation: sum(move.translation, offset) })
      adjusted.delete(id)
    }
  }
  for (const [id, offset] of adjusted) {
    if (!profile.hide?.includes(id)) moves.push({ ids: [id], translation: [...offset] })
  }
  return moves
}

export type SeatFrame = Pick<ChassisInfo, 'activeProfile' | 'keepouts' | 'sideInnerZ'> & {
  gpuD?: ChassisInfo['gpuD']
  mounts?: { gpu?: NonNullable<ChassisInfo['mounts']>['gpu'] }
}
export function registerSandwichSeat<H extends SeatFrame>(h: H, hash?: string) {
  if (hash !== 'v-847002411fd846') return h
  const gpu = h.mounts?.gpu
  const riser = gpu?.riser
  // The old corner sits 3.9 mm inboard of the declared thickness gauge
  // in all ten profiles. Reject replacement layouts and double application.
  if (!h.mounts || !gpu?.at || h.sideInnerZ?.negative == null || h.gpuD === undefined) return h
  const datum = gpu.at[2] - h.sideInnerZ.negative - h.gpuD
  if (
    !h.activeProfile ||
    !Array.isArray(h.keepouts) ||
    riser?.owner !== 'riser-seat' ||
    riser.host?.owner !== 'riser-host' ||
    !Array.isArray(riser.at) ||
    !Number.isFinite(datum) ||
    Math.abs(datum - 3.9) > 0.001
  )
    return h

  // Use a single fixed datum for the legacy body corner and measured PEG
  // tips. No GPU dimensions, power supply setting or collision overrides.
  const offset = fixes[0]!.offset
  const corrected = { ...gpu, at: sum(gpu.at, offset), riser: { ...riser, at: sum(riser.at, offset) } }
  const keepouts = h.keepouts.map((part) => {
    const fix = fixes.find((f) => f.ids.includes(part.owner))
    return fix ? { ...part, min: sum(part.min, fix.offset), max: sum(part.max, fix.offset) } : part
  })
  const activeProfile = { ...h.activeProfile, moves: registeredMoves(h.activeProfile) }
  return {
    ...h,
    [tightBracket]: activeProfile.id === 'slot200' && h.gpuD === 40,
    keepouts,
    activeProfile,
    mounts: { ...h.mounts, gpu: corrected },
  }
}
