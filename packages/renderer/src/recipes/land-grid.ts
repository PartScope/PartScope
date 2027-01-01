// Approximate land distribution. Shared by CPU and socket; not a netlist.
export function landGrid(nx: number, ny: number, count: number) {
  const candidates: { tx: number; ty: number; priority: number }[] = []
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const tx = i - (nx - 1) / 2,
        ty = j - (ny - 1) / 2
      const rank = Math.min(i, nx - i - 1) + Math.min(j, ny - j - 1)
      candidates.push({
        tx: tx + ((ty + 0.5) % 2 ? 0.14 : -0.14),
        ty,
        priority: Math.min(rank + 0.1, Math.abs(ty) + 1.5 * Math.min(i, nx - i - 1)),
      })
    }
  return candidates.sort((a, b) => b.priority - a.priority).slice(0, count)
}
