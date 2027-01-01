// Node-only entry for the workbench and offline assembly checks.
import { ModelStore } from '@partscope/store'
function installed() {
  const store = new ModelStore()
  try {
    return store.catalog().products
  } finally {
    store.close()
  }
}
export default installed()
