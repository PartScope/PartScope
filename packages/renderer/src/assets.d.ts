interface Window {
  PS_ASSETS?: Record<string, string>
}

// Optional instrumentation used by the build preview and performance tests.
declare var __partscopeLoad: ((id: string, phase: string, count?: number) => void) | undefined
