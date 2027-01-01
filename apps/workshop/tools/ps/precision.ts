import type { Document as GltfDocument } from '@gltf-transform/core'
import { NodeIO, Logger } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'

// In glTF the units are metres. The default writer treats translations up
// to 10 micrometres as zero. A solder mask or an ink layer can be thinner.
// Retain the authored local transform without changing the document, mesh,
// registration, centre, tolerances, extensions or other NodeIO instances.
class ComponentIO extends NodeIO {
  async writeJSON(doc: GltfDocument, options?: Parameters<NodeIO['writeJSON']>[1]) {
    const result = await super.writeJSON(doc, options)
    const nodes = doc.getRoot().listNodes()
    for (const [i, def] of (result.json.nodes || []).entries()) {
      if (def.translation || def.matrix) continue
      const node = nodes[i]
      if (!node) throw Error('Missing exported node ' + i)
      const v = node.getTranslation()
      if (v.some((n) => Math.abs(n) > 1e-12)) def.translation = [...v]
    }
    return result
  }
}
export function componentIO() {
  return new ComponentIO().registerExtensions(ALL_EXTENSIONS).setLogger(new Logger(Logger.Verbosity.ERROR))
}
