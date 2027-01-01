declare module 'gltf-validator' {
  export interface ValidationReport {
    issues: {
      numErrors: number
      numWarnings: number
      truncated: boolean
      messages: { code: string; message: string; pointer?: string; severity: number }[]
    }
    info?: { totalTriangleCount: number; totalVertexCount: number }
  }
  export function version(): string
  export function validateBytes(
    source: Uint8Array,
    options?: { uri?: string; maxIssues?: number },
  ): Promise<ValidationReport>
  const validator: { version: typeof version; validateBytes: typeof validateBytes }
  export default validator
}
