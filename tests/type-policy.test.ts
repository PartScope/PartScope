import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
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
  assert.equal(config.options.allowJs, false)
  assert.equal(config.options.noUnusedLocals, true)
  assert.equal(config.options.noImplicitAny, true)
  assert.equal(config.options.noUncheckedIndexedAccess, true)
  assert.equal(config.options.noCheck ?? false, false)
  const violations: string[] = []
  const sources = config.fileNames.map((f) => relative(process.cwd(), f).replaceAll('\\', '/'))
  assert.ok(sources.includes('packages/i18n/src/react.tsx') && sources.includes('apps/web/vite.config.ts'))
  // A source archive has no Git metadata. In a checkout, also check for
  // untyped entry points outside tsconfig and files excluded by a bad glob.
  if (existsSync('.git')) {
    const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    }).split('\0')
    const checked = new Set(sources)
    for (const file of files) {
      if (file.endsWith('.html')) {
        const html = readFileSync(file, 'utf8')
        for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
          if (!body?.trim() || /\btype=["']application\/(?:ld\+)?json["']/i.test(attrs ?? '')) continue
          if (body.trim() !== '/*REVIEW_SCRIPT*/') violations.push(file + ': inline JavaScript source')
        }
      }
      if (/\.[cm]?jsx?$/.test(file)) violations.push(file + ': JavaScript source')
      if (/\.[cm]?tsx?$/.test(file) && !checked.has(file)) violations.push(file + ': outside typecheck')
    }
  }
  const program = ts.createProgram(config.fileNames, config.options)
  const checker = program.getTypeChecker()
  function unsafeType(type: ts.Type): boolean {
    if (type.flags & ts.TypeFlags.Any) return true
    if (
      checker.isArrayType(type) &&
      (checker.getIndexTypeOfType(type, ts.IndexKind.Number)?.flags ?? 0) & ts.TypeFlags.Any
    )
      return true
    // Constructors with no input may default to any even with noImplicitAny.
    if (type.aliasTypeArguments?.some((arg) => arg.flags & ts.TypeFlags.Any)) return true
    if (
      type.flags & ts.TypeFlags.Object &&
      (type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference &&
      /^(?:Map|Set|WeakMap|WeakSet|Promise|Iterator|Array|Generator|MapIterator|IterableIterator|ReadonlySet|ReadonlyMap)$/.test(
        type.symbol?.name ?? '',
      )
    ) {
      return checker
        .getTypeArguments(type as ts.TypeReference)
        .some((arg) => !!(arg.flags & ts.TypeFlags.Any))
    }
    return false
  }
  for (const name of sources) {
    const parsed = program.getSourceFile(resolve(name))
    if (!parsed) throw Error(name)
    const source = parsed.text
    const visit = (n: ts.Node): void => {
      if (n.kind === ts.SyntaxKind.AnyKeyword)
        violations.push(name + ':' + (parsed.getLineAndCharacterOfPosition(n.getStart(parsed)).line + 1))
      // Catch values inherited from JSON, message events and untyped APIs in the application.
      if (
        ts.isIdentifier(n) &&
        (ts.isVariableDeclaration(n.parent) || ts.isBindingElement(n.parent) || ts.isParameter(n.parent)) &&
        n.parent.name === n
      ) {
        const type = checker.getTypeAtLocation(n)
        if (unsafeType(type))
          violations.push(name + ': ' + n.text + ' inferred as ' + checker.typeToString(type))
      }
      ts.forEachChild(n, visit)
    }
    visit(parsed)
    if (/[/*]\s*@ts-(?:ignore|nocheck|expect-error)\b/i.test(source))
      violations.push(name + ': diagnostic suppression')
  }
  assert.equal(
    violations.length,
    0,
    violations.length + ' type violations\n' + violations.slice(0, 25).join('\n'),
  )
})
