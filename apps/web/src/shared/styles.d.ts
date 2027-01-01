import 'react'

// React forwards CSS custom properties to the element's inline style.
declare module 'react' {
  interface CSSProperties {
    [name: `--${string}`]: string | number | undefined
  }
}
