// SPDX-License-Identifier: AGPL-3.0-only
import * as T from 'three'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
import { panelShadows } from '@partscope/renderer/studio/panel-shadows'

// The baffle is entirely outside this camera's frustum, halfway between
// the receiver and a single rectangular lamp. There is no ambient light.
export function probe() {
  RectAreaLightUniformsLib.init()
  const renderer = new T.WebGLRenderer({ alpha: true })
  renderer.setSize(128, 128)
  const gl = renderer.getContext()
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-0.18, 0.18, 0.18, -0.18, 0.01, 2)
  camera.position.z = 1
  const material = new T.MeshStandardMaterial({ roughness: 0.42, color: 0xdedede })
  const receiver = new T.Mesh(new T.PlaneGeometry(0.8, 0.7), material)
  const opaque = new T.MeshStandardMaterial()
  const glass = new T.MeshPhysicalMaterial({ transmission: 1 })
  const mask = new T.DataTexture(new Uint8Array(16), 2, 2)
  mask.needsUpdate = true
  const perforated = new T.MeshStandardMaterial({ alphaTest: 0.3, alphaMap: mask })
  const baffle = new T.Mesh(new T.BoxGeometry(0.157, 0.14, 0.009), opaque)
  baffle.position.set(0.31, 0, 0.31)
  receiver.castShadow = receiver.receiveShadow = baffle.castShadow = true
  const panel = new T.RectAreaLight(0xffffff, 14, 0.103, 0.22)
  panel.position.set(0.62, 0, 0.62)
  panel.lookAt(0, 0, 0)
  scene.add(panel, receiver, baffle)
  const bank = panelShadows(renderer, scene, 1536)
  const pixel = new Uint8Array(4)
  const initial = material.onBeforeCompile
  function read() {
    bank.prepare(true, false, 0)
    bank.shade(scene, () => renderer.render(scene, camera))
    gl.readPixels(64, 64, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    if (gl.getError() !== gl.NO_ERROR || material.onBeforeCompile !== initial)
      throw Error('Studio render state was not restored')
    return pixel[1]!
  }
  try {
    return [0, 0.96].map((metalness) => {
      material.metalness = metalness
      material.emissive.set(0)
      baffle.visible = false
      const clear = read()
      baffle.visible = true
      const blocked = read()
      baffle.position.y = 0.22
      const shifted = read()
      baffle.position.y = 0
      baffle.material = glass
      const pane = read()
      baffle.material = opaque
      const closed = read()
      baffle.material = perforated
      const aperture = read()
      baffle.material = opaque
      const restored = read()
      material.emissive.setHex(0x54821b)
      const luminous = read()
      return { clear, blocked, shifted, pane, closed, aperture, restored, luminous }
    })
  } finally {
    bank.dispose()
    for (const item of [material, opaque, glass, mask, perforated, receiver.geometry, baffle.geometry])
      item.dispose()
    renderer.dispose()
  }
}
