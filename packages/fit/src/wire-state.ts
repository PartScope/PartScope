import type { MeasuredWire, ProposedWire, Wire } from './routes.ts'

// Unavailable leads stay in the build report. Lighting chains acquire
// their second endpoint only after the connector rack is positioned.
export function hasWireEndpoints(line: ProposedWire): line is Wire {
  return Boolean(line.from && line.to && !line.unavailable)
}

export function completeWire(line: Partial<Wire>): line is MeasuredWire {
  return !!(
    line?.from &&
    line.to &&
    line.fromAxis &&
    line.toAxis &&
    line.radius != null &&
    line.length != null
  )
}
