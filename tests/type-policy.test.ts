import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { test } from 'node:test'
import ts from 'typescript'

test('all project TypeScript is strict and forbids explicit any and suppressed diagnostics', () => {
  const config = ts.getParsedCommandLineOfConfigFile(
    resolve('tsconfig.json'),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic(error) {
        throw Error(String(error.messageText))
      },
    },
  )
  assert.ok(config)
  assert.deepEqual(config.errors, [])
  assert.equal(config.options.strict, true)
  assert.equal(config.options.noImplicitAny, true)
  assert.equal(config.options.noUncheckedIndexedAccess, true)
  assert.equal(config.options.noCheck ?? false, false)
  const violations: string[] = []
  const sources = config.fileNames.map((f) => relative(process.cwd(), f).replaceAll('\\', '/'))
  assert.ok(sources.includes('packages/i18n/src/react.tsx') && sources.includes('apps/web/vite.config.ts'))
  for (const name of sources) {
    const source = readFileSync(name, 'utf8')
    const parsed = ts.createSourceFile(name, source, ts.ScriptTarget.Latest)
    function visit(n: ts.Node) {
      if (n.kind === ts.SyntaxKind.AnyKeyword)
        violations.push(name + ':' + (parsed.getLineAndCharacterOfPosition(n.getStart(parsed)).line + 1))
      ts.forEachChild(n, visit)
    }
    visit(parsed)
    if (/[/*]\s*@ts-(?:ignore|nocheck|expect-error)\b/i.test(source))
      violations.push(name + ': diagnostic suppression')
  }
  assert.deepEqual(violations, [])
})
