import type { Catalog } from '@partscope/contract'
type TextAsset = { url: string; size: number }
export type Registry = Catalog & { englishText?: TextAsset }
export function loadRegistry(address: string, signal?: AbortSignal): Promise<Registry>
export function loadEnglishText(
  asset: TextAsset,
  signal: AbortSignal | undefined,
  products: readonly unknown[],
): Promise<ReadonlyMap<string, string>>
export function registryURL(value: string): string
export function getObject(value: string, signal?: AbortSignal): Promise<Uint8Array>
export function modelBuffer(value: string | URL, signal?: AbortSignal): Promise<ArrayBuffer>
export function modelJSON(value: string | URL, signal?: AbortSignal): Promise<unknown>
export function projectObjects(value: Uint8Array, base: string, sizes?: Record<string, number>): unknown
