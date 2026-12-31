import assert from 'node:assert/strict'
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
  const program = ts.createProgram(config.fileNames, config.options)
  const checker = program.getTypeChecker()
  for (const name of sources) {
    const parsed = program.getSourceFile(resolve(name))
    if (!parsed) throw Error(name)
    const source = parsed.text
    const visit = (n: ts.Node): void => {
      if (n.kind === ts.SyntaxKind.AnyKeyword)
        violations.push(name + ':' + (parsed.getLineAndCharacterOfPosition(n.getStart(parsed)).line + 1))
      // Catch values inherited from JSON, message events and untyped APIs in the application.
      // Legacy test harnesses still load unconverted JS via dynamic imports.
      if (
        !name.startsWith('tests/') &&
        ts.isIdentifier(n) &&
        (ts.isVariableDeclaration(n.parent) || ts.isBindingElement(n.parent) || ts.isParameter(n.parent)) &&
        n.parent.name === n
      ) {
        const type = checker.getTypeAtLocation(n)
        if (
          type.flags & ts.TypeFlags.Any ||
          (checker.isArrayType(type) &&
            (checker.getIndexTypeOfType(type, ts.IndexKind.Number)?.flags ?? 0) & ts.TypeFlags.Any)
        )
          violations.push(name + ': ' + n.text + ' inferred as ' + checker.typeToString(type))
      }
      ts.forEachChild(n, visit)
    }
    visit(parsed)
    if (/[/*]\s*@ts-(?:ignore|nocheck|expect-error)\b/i.test(source))
      violations.push(name + ': diagnostic suppression')
  }
  assert.deepEqual(violations, [])
})
