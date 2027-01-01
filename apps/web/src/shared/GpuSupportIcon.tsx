import React from 'react'

// Side elevation: the card bears on a telescoping column with a wide foot.
export function GpuSupportIcon({
  size = 24,
  strokeWidth = 1.65,
  ...props
}: React.SVGProps<SVGSVGElement> & { size?: number | string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="M1.5 2.5H4v10M4 4h16.75A1.25 1.25 0 0 1 22 5.25v3.5A1.25 1.25 0 0 1 20.75 10H4" />
      <path d="M7 7h3m3 0h1m3 0h1M13 12.5h8M17 12.5v3m-2 5.5v-5.5h4V21m-8 0h11" />
    </svg>
  )
}
