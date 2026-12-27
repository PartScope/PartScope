# Release checklist

**English** · [简体中文](acceptance.zh-CN.md)

1. In a clean checkout with no private configuration or models, run `npm ci`, `npm run verify` and `npm run build:cloud`. Check that the static output excludes work orders, account data and local packages.
2. Run `npm run serve:static`. In a fresh browser profile inspect one product, errors, geometry requests, group selection and sources. Change products and return to verify cache reuse.
3. Open the G360 and MasterFrame 400 demo. Inspect both hoses, the top mount, slot covers, fan replacements, rotation and scale. Swap the board and check slot alignment and rear cable paths. Verify that the UI distinguishes estimates from failed checks.
4. Check the source commit, model license, requests and corrections under **Open source & community**. Check a desktop and a narrow layout. Switch languages while keeping the current model and build. Reopen a visited model offline, reconnect and test updates.
5. In the model repository run `npm run verify`, `npm run test:contract` and `npm run build:cloud`. Install independent packages in an empty library and read back the versions. Record the tests and their limits.
6. After CI passes, check the production branch, build commit, index and release digests. Revert a faulty change through a reviewed pull request. Keep historical packages available.
