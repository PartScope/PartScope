// Host-side measurement datums in mm. The two board production trees
// are intentionally absent from the import graph. Reference positions
// correspond to the approved measurements in the independent gauge sets.
const holes: [number, number][] = [
  [33.02, 6.35],
  [165.1, 6.35],
  [237.49, 6.35],
  [10.16, 163.83],
  [165.1, 163.83],
  [237.49, 163.83],
  [10.16, 288.29],
  [165.1, 288.29],
  [237.49, 288.29],
]
export const ice = {
  ww: 291.685,
  hh: 308.915,
  dd: 45.203,
  L: 5.147,
  T: 3.915,
  zShift: (5.176 - 40.027) / 2,
  holes,
  dimms: [
    ['A', 19.96],
    ['B', 31.12],
  ] as const,
}
export const edition = {
  ww: 290.43,
  hh: 311.75,
  dd: 53.73,
  L: 9.25,
  T: 6.4,
  zShift: (7.13 - 46.6) / 2,
  thick: 1.65,
  holes,
}
export const memories = [191.13, 200.47, 209.87, 219.25].map((x, i) => ({
  x,
  y: 94.5,
  angle: Math.PI / 2,
  reverse: false,
  id: 'DIMM_' + ['A1', 'A2', 'B1', 'B2'][i],
}))
export const expansion = [203.64, 284.92].map((y, i) => ({ id: 'PCIE' + (i + 1), x: 41.72, y, len: 89 }))
export const M2 = (
  [
    [45.18, 181.2],
    [35.77, 220.75],
    [35.81, 243.77],
    [35.86, 266.7],
    [172.15, 264.52],
  ] as [number, number][]
).map(([x, y], i) => ({ id: 'M2_' + (i + 1), x, y, sizes: i ? [42, 60, 80] : [42, 60, 80, 110] }))
