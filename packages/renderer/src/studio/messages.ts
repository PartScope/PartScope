// One message per operation keeps payloads paired with their discriminant.
export type Message<Operations> = {
  [K in keyof Operations]: { op: K; value: Operations[K]; version?: number }
}[keyof Operations]
export type Sender<Operations> = <K extends keyof Operations>(
  op: K,
  value: Operations[K],
  version?: number,
) => void
export type RendererEvent<Operations> = {
  data: Message<Operations> | { op: 'dispose'; value?: undefined; version?: undefined }
}
export interface RenderJob<In, Out> {
  postMessage<K extends keyof In>(
    message: { op: K; value: In[K]; version?: number },
    transfer?: Transferable[],
  ): void
  onmessage?:
    ((event: MessageEvent<Message<Out> | { op: 'boot'; value: boolean; version?: undefined }>) => void) | null
  onerror?: ((event: { message: string }) => void) | null
  end(failed?: boolean): void
}
export interface Viewport {
  w: number
  h: number
  ratio: number
}
export interface PointerPayload extends Pick<
  MouseEvent,
  | 'type'
  | 'buttons'
  | 'button'
  | 'shiftKey'
  | 'altKey'
  | 'ctrlKey'
  | 'metaKey'
  | 'clientX'
  | 'clientY'
  | 'pageX'
  | 'pageY'
> {
  pointerId?: number
  pointerType?: string
  deltaY?: number
  deltaMode?: number
}
export type InputPayload = PointerPayload | Pick<KeyboardEvent, 'type' | 'key' | 'code'>
export interface InputOperations {
  input: InputPayload
  visibility: boolean
  resize: Viewport
}
