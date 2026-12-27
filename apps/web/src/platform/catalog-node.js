// Node-only entry for the workbench and offline assembly checks.
import { ModelStore } from '@partscope/store'
const store = new ModelStore()
try {
  var included = store.catalog().products
} finally {
  store.close()
}
export default included
