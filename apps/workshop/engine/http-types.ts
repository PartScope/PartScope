import type { ServerResponse } from 'node:http'
export type Reply = (res: ServerResponse, data: unknown, type?: string, status?: number) => void
export type Send = (res: ServerResponse, data: Buffer, name: string) => void
