export function profileFor(product) {
  return product?.profile
}
export const indexFor = (d, role) => d?.parts.findIndex((p) => p.id === (d.targets[role] || role)) ?? -1
