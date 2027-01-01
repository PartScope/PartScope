import * as T from 'three'

// A shadow receiver outside the model tree. Neither raycasts, fitting nor
// the builder's millimetre measurements include the photography set.
export function contactShadow(scene: T.Scene) {
  const material = new T.ShadowMaterial({ color: 0, transparent: true, depthWrite: false })
  material.onBeforeCompile = (program) => {
    program.vertexShader =
      'varying vec2 footprint;\n' +
      program.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        footprint = (uv-.5)*4.6;
      `,
      )
    program.fragmentShader =
      'varying vec2 footprint;\n' +
      program.fragmentShader.replace(
        '#include <tonemapping_fragment>',
        `
        // Smooth penumbra from the box and a short shadow from the key.
        // Softly taper both before the edge of the receiver.
        float d=length(max(abs(footprint)-.70,vec2(0.)));
        float contact=exp(-5.7*d*d);
        float falloff=1.-smoothstep(.32,1.47,d);
        gl_FragColor.a=falloff*(.72*contact+.36*gl_FragColor.a*(1.-.62*contact));
        #include <tonemapping_fragment>
      `,
      )
  }
  const plane = new T.Mesh(new T.PlaneGeometry(), material)
  plane.name = 'Studio shadow receiver'
  plane.receiveShadow = true
  plane.rotation.x = -Math.PI / 2
  plane.visible = false
  plane.renderOrder = -1
  plane.raycast = () => {}
  let placed = false
  return {
    place(box: T.Box3 | null, scale = 1) {
      placed = false
      plane.visible = false
      if (!box || box.isEmpty()) return
      const { x, z } = box.getSize(new T.Vector3()).multiplyScalar(scale)
      if (!(x > 0 && z > 0)) return
      box.getCenter(plane.position).multiplyScalar(scale)
      plane.position.y = box.min.y * scale - 0.0001
      plane.scale.set(x * 2.3, z * 2.3, 1)
      if (!plane.parent) scene.add(plane)
      placed = true
    },
    show(eye: T.Vector3, enabled: boolean) {
      plane.visible = placed && enabled && eye.y > plane.position.y
    },
    dispose() {
      plane.removeFromParent()
      plane.geometry.dispose()
      material.dispose()
    },
  }
}
