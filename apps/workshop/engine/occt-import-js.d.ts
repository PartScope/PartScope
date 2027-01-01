declare module 'occt-import-js' {
  export type Color = [number, number, number]
  type Attribute = { array: number[] }
  interface Mesh {
    color?: Color
    attributes: { position: Attribute; normal?: Attribute }
    index: Attribute
    brep_faces?: { first: number; last: number; color?: Color | null }[]
  }
  export interface Occt {
    ReadStepFile(
      bytes: Uint8Array,
      options: {
        linearUnit: 'millimeter'
        linearDeflectionType: 'absolute_value'
        linearDeflection: number
        angularDeflection: number
      },
    ): { success: boolean; meshes?: Mesh[] }
  }
  export default function load(): Promise<Occt>
}
