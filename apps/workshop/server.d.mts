import type {IncomingMessage,ServerResponse} from 'node:http'
export interface EmbeddedWorkshop {
  handle(req: IncomingMessage, res: ServerResponse): Promise<void>
  start(): void
  stop(): Promise<void>
  lib: {close(): void}
}
export function openWorkshop(options:{
  dir: string
  loadExamples: boolean
  verbose: boolean
  portal: boolean
  webRoot: string
}):Promise<EmbeddedWorkshop>
