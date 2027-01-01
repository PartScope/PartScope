import type { PointLight, InstancedMesh, BatchedMesh, Mesh, Object3D, Texture, Line, Points } from 'three'

// GLTF assets may be created in another copy of Three (including the embedded preview).
export function isMesh(node: Object3D): node is Mesh {
  return 'isMesh' in node && node.isMesh === true
}

export function isRenderable(node: Object3D): node is Mesh | Line | Points {
  return (
    isMesh(node) ||
    ('isLine' in node && node.isLine === true) ||
    ('isPoints' in node && node.isPoints === true)
  )
}

export function isTexture(value: unknown): value is Texture {
  return typeof value === 'object' && value !== null && 'isTexture' in value && value.isTexture === true
}

export function isInstancedMesh(node: Object3D): node is InstancedMesh {
  return 'isInstancedMesh' in node && node.isInstancedMesh === true
}
export function isBatchedMesh(node: Object3D): node is BatchedMesh {
  return 'isBatchedMesh' in node && node.isBatchedMesh === true
}

export function isPointLight(node: Object3D): node is PointLight {
  return 'isPointLight' in node && node.isPointLight === true
}
