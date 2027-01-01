import type { StockPacket, RecipeKit, StockLocation, StockProof, StandardPart } from './types.ts'
import type { Group } from 'three'
import * as T from 'three'

// The transfer packet retains the KiCad library terms. It is deliberately
// distinct from the author-only standard route. The approved GLB, STEP
// source and landing probes are verified offline by public-packet.ts.
const local = new WeakMap<
  RecipeKit,
  Map<
    StockPacket,
    { proof: StockProof; components: { geometry: T.BufferGeometry; material: T.MeshStandardMaterial }[] }
  >
>()
const license = 'CC-BY-SA-4.0+KiCad'
const isSha = (t: string) => /^[a-f0-9]{64}$/.test(t)
const allowed = new Set(['ferrite', 'solder', 'ceramic', 'paint', 'ink', 'mould', 'polymer'])
export function readMeshArray(
  s: string,
  Type: Float32ArrayConstructor | Uint32ArrayConstructor = Float32Array,
) {
  const u = Uint8Array.fromBase64
    ? Uint8Array.fromBase64(s)
    : Uint8Array.from(atob(s), (t) => t.charCodeAt(0))
  return new Type(u.buffer, u.byteOffset, u.byteLength / 4)
}
export function requireKiCad(packet: StockPacket | undefined, id: string) {
  const p = packet?.proof,
    q = p?.checks
  const notice = packet?.notices?.['NOTICE.txt'],
    terms = packet?.notices?.['KICAD-LICENSE.md']
  const source = p?.sources?.[0]?.url
  if (
    !p ||
    packet.format !== 'PartScope/mesh/1' ||
    packet.source !== 'kicad' ||
    packet.license !== license ||
    p.id !== id ||
    !/^kicad-[a-z0-9-]{1,70}$/.test(id) ||
    !p.key.startsWith(id.replace(/^kicad-/, 'kicad.') + '@') ||
    !/^[a-f0-9]{40}$/.test(packet.revision) ||
    !source?.startsWith(
      'https://gitlab.com/kicad/libraries/kicad-packages3D/-/raw/' + packet.revision + '/',
    ) ||
    !source.endsWith('/' + p.footprint + '.step') ||
    typeof notice !== 'string' ||
    typeof terms !== 'string' ||
    ![license, p.footprint, p.key, packet.credit, source].every((v) => v && notice.includes(v)) ||
    !terms.includes('KiCad Libraries License') ||
    !terms.includes('creativecommons.org/licenses/by-sa/4.0/legalcode') ||
    !terms.includes('Licensed Material') ||
    q?.tool !== 'PartScope/KiCad-seat/1' ||
    ![p.validation, p.sha256, p.original, q.notice, q.license].every(isSha) ||
    q.license !== '45d2bce75e5a4208f5afb01b8fb2c406e700371c4fe2b5f5cd5c443d46db4d8f' ||
    q.step !== p.original ||
    q.sha256 !== p.sha256 ||
    p.pins !== q.contacts ||
    p.contacts !== p.pins ||
    p.rays !== p.pins * 5 ||
    q.rays !== p.rays ||
    !Number.isInteger(p.pins) ||
    p.pins < 2 ||
    p.pins > 64 ||
    packet.fit?.mount !== 'smd' ||
    !Array.isArray(q.lands) ||
    q.lands.length !== p.pins ||
    !Array.isArray(p.size) ||
    p.size.length !== 3 ||
    !p.size.every((x, i) => Number.isFinite(x) && x > 0 && Math.abs(x - q.size[i]!) < 0.0011) ||
    !Array.isArray(packet.mesh) ||
    packet.mesh.length < 2 ||
    packet.mesh.some((m) => !allowed.has(m.finish))
  )
    throw Error('KiCad 公共件的来源、许可或焊端量规不符 ' + id)
  return p
}
function materialize(k: RecipeKit, packet: StockPacket | undefined, id: string) {
  if (!packet) throw Error('Missing KiCad part ' + id)
  let cache = local.get(k)
  if (!cache) {
    cache = new Map()
    local.set(k, cache)
  }
  const present = cache.get(packet)
  if (present) {
    if (present.proof.id !== id) throw Error('不匹配的公共件 ' + id)
    return present
  }
  const proof = requireKiCad(packet, id)
  let triangles = 0
  const components = packet.mesh.map((entry) => {
    const geometry = new T.BufferGeometry()
    const pos = readMeshArray(entry.v),
      norm = readMeshArray(entry.n),
      indices = readMeshArray(entry.i, Uint32Array)
    if (
      !pos.length ||
      pos.length !== norm.length ||
      pos.length % 3 ||
      indices.length % 3 ||
      !indices.length ||
      !pos.every(Number.isFinite) ||
      !norm.every(Number.isFinite) ||
      indices.some((t) => t * 3 >= pos.length)
    )
      throw Error('无效的 KiCad 实体顶点 ' + id)
    triangles += indices.length / 3
    geometry.setAttribute('position', new T.BufferAttribute(pos, 3))
    geometry.setAttribute('normal', new T.BufferAttribute(norm, 3))
    geometry.setIndex(new T.BufferAttribute(indices, 1))
    const [rgb, metalness, roughness] = entry.style
    const material = k.surface(entry.finish, new T.Color().fromArray(rgb), {
      metalness,
      roughness,
      width: proof.size[0],
      height: proof.size[1],
    })
    material.name = entry.finish
    return { geometry, material }
  })
  if (triangles !== proof.checks.triangles) throw Error('KiCad 公共件三角形计数不一致 ' + id)
  const record = { components, proof }
  cache.set(packet, record)
  const credits = (k.settings.stockNotices ??= {})
  credits[id] = {
    key: proof.key,
    credit: packet.credit,
    license,
    url: proof.sources[0]!.url,
    notices: packet.notices ?? {},
  }
  return record
}

// Milling, scales and arbitrary mirroring are not placement operations.
// Back-side entries flip about local X before the clockwise turn, matching
// the work order's verifyStock transform. Coordinates are body centres in mm.
export function mountKiCad(
  k: RecipeKit,
  part: Group,
  packet: StockPacket | undefined,
  id: string,
  poses: StockLocation[],
) {
  if (!Array.isArray(poses) || !poses.length || poses.length > 25000) throw Error('缺少 KiCad 装配坐标 ' + id)
  const { components, proof } = materialize(k, packet, id)
  const ledger: StandardPart[] = [],
    transforms = poses.map(({ x, y, z, turn = 0, back = false, ref }) => {
      if (![x, y, z, turn].every(Number.isFinite) || typeof back !== 'boolean')
        throw Error('错误的 KiCad 装配坐标 ' + id)
      const rot = new T.Quaternion().setFromEuler(
        new T.Euler(back ? Math.PI : 0, 0, (-turn * Math.PI) / 180, 'ZXY'),
      )
      const pos = new T.Vector3(x - k.W / 2, k.H / 2 - y, z)
      const transform = new T.Matrix4().makeRotationFromQuaternion(rot).setPosition(pos)
      ledger.push({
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
        back,
        source: 'kicad',
        license,
        ...(ref ? { ref } : {}),
      })
      return transform
    })
  for (const { geometry, material } of components) {
    const mesh = k.instances(part, material, geometry, transforms, material.name)
    mesh.userData.profile = id
    mesh.userData.stockVersion = proof.key
    mesh.userData.stockModel = proof.sha256
  }
  ;(k.settings.standardParts ??= []).push(...ledger)
  return ledger
}
