import type { ReviewInput, ReviewMessage } from './index.ts'
// Keep the worker entry independent of the importable metrology module.
// Both the receipt replayer and inspection use the same aperture solver.
import { parentPort, workerData } from 'node:worker_threads'
import { Library } from '../../library.ts'
import { need } from '../../util.ts'
import { contentDigest } from '../../audit.ts'
import { measure } from './measure.ts'
import { admission } from './gates.ts'

const input: ReviewInput | undefined = workerData
if (input?.scope === 'crew-inspect/1' && parentPort) {
  const lib = new Library(input.base)
  let message: ReviewMessage
  try {
    const { doc } = lib.read(input.id, input.rev)
    need(contentDigest(doc) === input.content, '工单版本已变化')
    if (input.admission || (!doc.sandbox && !input.lines)) {
      const gate = admission(lib, doc)
      need(
        !gate.issues.length && input.admission === gate.stamp,
        gate.issues[0]?.issue || '复测前收据或上游见证已经变化',
        409,
        'STALE',
      )
    }
    message = { value: input.lines ? await measure(lib, doc, input.lines) : await measure(lib, doc) }
  } catch (e) {
    message = {
      failure: String(e instanceof Error ? e.message : String(e)).slice(0, 1500),
      code:
        e != null && typeof e === 'object' && 'code' in e && typeof e.code === 'string' ? e.code : undefined,
    }
  } finally {
    lib.close()
  }
  parentPort.postMessage(message)
}
