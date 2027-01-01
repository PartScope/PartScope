import type { Pair } from '@partscope/fit/types'
import type { RecipeKit, StockPacket, StandardPart, StockEntry } from './types.ts'
import type { Group } from 'three'
import { pcbStack, reference } from '@partscope/fit/pcie'
import * as T from 'three'
import { mountKiCad, readMeshArray as floats } from './kicad-part.ts'

// Read the factory export in engineering coordinates. The only transform
// permitted here is rigid placement. Never stretch an edge connector.
// A repeated part only needs one set of decoded buffers per scene. The
// supplied kit is unique to that scene and is never retained by this cache.
const localStock = new WeakMap<
  RecipeKit,
  Map<StockEntry, { geo: T.BufferGeometry; material: T.MeshStandardMaterial }>
>()
export function mountStock(
  k: RecipeKit,
  part: Group,
  packet: StockPacket | undefined,
  id: string,
  x: number,
  y: number,
  z: number,
  turn = 0,
) {
  if (id.startsWith('kicad-')) return mountKiCad(k, part, packet, id, [{ x, y, z, turn }])[0]!
  const proof = packet?.proof
  if (
    !proof ||
    packet.format !== 'PartScope/mesh/1' ||
    proof.id !== id ||
    (proof.mechanical
      ? proof.contacts !== null || proof.checks == null
      : !proof.pins || proof.contacts !== proof.pins) ||
    !proof.validation ||
    packet.license !== 'author'
  )
    throw Error('缺少经量规复核的公共件 ' + id)
  const info: StandardPart = {
    id,
    owner: part.name,
    key: proof.key,
    sha256: proof.sha256,
    validation: proof.validation,
    size: proof.size,
    contacts: proof.contacts,
    pitch: proof.pitch,
    at: [x, y, z],
    turn,
  }
  let cache = localStock.get(k)
  if (!cache) {
    cache = new Map()
    localStock.set(k, cache)
  }
  for (const entry of packet.mesh) {
    let component = cache.get(entry)
    if (!component) {
      const geo = new T.BufferGeometry()
      geo.setAttribute('position', new T.BufferAttribute(floats(entry.v), 3))
      geo.setAttribute('normal', new T.BufferAttribute(floats(entry.n), 3))
      geo.setIndex(new T.BufferAttribute(floats(entry.i, Uint32Array), 1))
      const [rgb, metal, rough] = entry.style
      const compound = entry.finish === 'mould'
      const cem = id === 'pcie-x16' || id === 'pcie-x16-cem4'
      const options = compound
        ? { width: proof.size[0], height: proof.size[1] }
        : cem && entry.finish === 'hardGold'
          ? { cemContact: true, roughness: 0.26, angle: 0, direction: 0.195 }
          : {}
      const color = compound
        ? new T.Color().fromArray(rgb)
        : entry.finish === 'mask'
          ? k.mask.color
          : cem && entry.finish === 'fr4'
            ? '#503825'
            : cem && entry.finish === 'fr4Cut'
              ? '#b3905a'
              : undefined
      const material = entry.finish
        ? k.surface(entry.finish, color, options)
        : k.mat(new T.Color().fromArray(rgb), metal, rough)
      material.name = entry.name
      component = { geo, material }
      cache.set(entry, component)
    }
    const mesh = k.add(part, component.geo, component.material, x, y, z)
    mesh.rotation.z = (-turn * Math.PI) / 180
    mesh.name = entry.name
    mesh.userData.profile = id
    mesh.userData.stockVersion = proof.key
    mesh.userData.stockModel = proof.sha256
  }
  ;(k.settings.standardParts ??= []).push(info)
  return info
}

// South is the physical insertion edge. Only the outline above the
// 7 mm split belongs to the GPU. The keyed root stays open for 9 mm.
export function cardShoulders(key: number, south: number, bevel = 0): Pair[] {
  const x0 = key - 12.15,
    x1 = key + 72.15,
    y = south - 7 - bevel
  const r = 0.95 + bevel,
    cy = south - 8.05
  const arc = Array.from({ length: 21 }, (_, i): [number, number] => [
    key + r * Math.cos((i * Math.PI) / 20),
    cy - r * Math.sin((i * Math.PI) / 20),
  ])
  return [[x1 - bevel, y], [key + r, y], ...arc, [key - r, y], [x0 + bevel, y]]
}
export const boardStack = pcbStack // 1.50 core and two 18 µm mask faces
export function installCardEdge(
  k: RecipeKit,
  part: Group,
  key: number,
  south: number,
  back: number,
  front: number,
) {
  if (Math.abs(front - back - boardStack) > 0.001) throw Error('PCIe 卡边与主板材厚度不符')
  k.settings.cemEdge = true
  const info = mountStock(
    k,
    part,
    k.standard['pcie-x16'],
    'pcie-x16',
    key + reference.keyToTipX,
    south - 3.5,
    (back + front) / 2,
  )
  if (
    info.size.some((n, i) => Math.abs(n - [84.3, 7, 1.57][i]!) > 0.005) ||
    info.pitch !== 1 ||
    info.contacts !== 164
  )
    throw Error('接口版本不是已验证的 PCIe 5.0 ×16 卡边')
  k.settings.fingerKey = [key, south - 4.1]
  k.settings.pcie = {
    ...info,
    key,
    stockVersion: info.key,
    fingers: info.contacts,
    edge: south,
    standard: 'CEM 5.0',
    pad: [0.6, 3],
    sides: ['A', 'B'],
  }
}
