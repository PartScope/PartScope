// SPDX-License-Identifier: AGPL-3.0-only
type LabElements = {
  '#before': HTMLImageElement
  '#plate': HTMLImageElement
  '#cables': HTMLCanvasElement
  '#help': HTMLDialogElement
  '#apply': HTMLButtonElement
  '#reset': HTMLButtonElement
  '#source': HTMLAnchorElement
  '#language': HTMLAnchorElement
  '#builder': HTMLAnchorElement
}

export function $<K extends string>(selector: K) {
  const el = document.querySelector<K extends keyof LabElements ? LabElements[K] : HTMLElement>(selector)
  if (!el) throw Error('Missing cable lab control ' + selector)
  return el
}
export const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
