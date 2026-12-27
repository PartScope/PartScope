import type { Catalog } from '@partscope/contract'
export function loadRegistry(address: string, signal?: AbortSignal): Promise<Catalog>
export function registryURL(value: string): string
export function getObject(value: string, signal?: AbortSignal): Promise<Uint8Array>
export function modelBuffer(value: string | URL, signal?: AbortSignal): Promise<ArrayBuffer>
export function modelJSON(value: string | URL, signal?: AbortSignal): Promise<unknown>
export function projectObjects(value: Uint8Array, base: string, sizes?: Record<string, number>): unknown
