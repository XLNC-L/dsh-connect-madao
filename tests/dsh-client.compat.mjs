/**
 * npm run test:compat runs separately from the offline suite. Each version
 * gets its own React instance and the official SlotCore in a temporary prefix.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const slotsPackage = '@deepseek-ai/dsh-client-ui-slots'
const children = {
  'settings.section': { kind: 'list', scope: 'root' },
  'settings.section.icon': { kind: 'list', scope: 'root', inline: true },
  'plugins.bundle.config': { kind: 'keyed', scope: 'root' },
  'conversation.input.right': { kind: 'list', scope: 'session' },
}

for (const [version, react] of [['0.2.2-rc.5', '18.3.1'], ['0.3.0-rc.4', '19.3.1'], ['0.4.0-alpha.1', '19.3.1']]) {
  test(`DSH ${version} / React ${react} — published client and four UI entries`, t => {
    const dir = mkdtempSync(join(tmpdir(), 'madao-client-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    execFileSync(process.execPath, [
      process.env.npm_execpath, 'install', '--prefix', dir, '--ignore-scripts', '--no-audit',
      '--no-fund', '--no-save', '--legacy-peer-deps', '--no-package-lock',
      slotsPackage + '@' + version, 'react@' + react, 'react-dom@' + react, 'semver@7',
    ])
    const require = createRequire(join(dir, 'entry.cjs'))
    const React = require('react')
    const { renderToStaticMarkup } = require('react-dom/server')
    assert.equal(React.version, react)
    assert.ok(require('semver').satisfies(react, manifest.peerDependencies.react))
    const inject = manifest.dsh.client.inject
    assert.ok(inject.includes('@deepseek-ai/dsh-client-ui-plugin-manager'))
    assert.ok(!inject.includes('@deepseek-ai/dsh-client-ui-settings-plugins'))

    // The old package exports SlotCore directly. The new client registers
    // a module factory through the same loader as our own bundle.
    const modules = new Map()
    const window = { __ModuleLoader__: { load: ({ id, factory }) => modules.set(id, factory(require)) } }
    if (version === '0.2.2-rc.5') modules.set(slotsPackage, require(slotsPackage))
    else runInNewContext(readFileSync(require.resolve(slotsPackage + '/client'), 'utf8'), { window, queueMicrotask })
    runInNewContext(client, { window, console })
    const { SlotCore } = modules.get(slotsPackage)
    const slots = new SlotCore()
    const close = slots.register({ name: 'root', children }, () => null)
    const disposers = []
    let dictionary
    modules.get(manifest.name).apply({
      slots: {
        register: slots.register.bind(slots),
        inject(name, mount) {
          assert.ok(slots.spec(name))
          disposers.push(mount())
        },
      },
      locale: {
        register(_ns, dictionaries) { dictionary = dictionaries.zh },
        bind: () => key => dictionary[key] ?? key,
      },
      effect: setup => setup(),
    })
    for (const name of Object.keys(children)) {
      const entries = slots.entriesOfSlot(name)
      assert.equal(entries.length, 1, name)
      const [entry] = entries
      const id = name === 'conversation.input.right' ? manifest.name + '-chip' : manifest.name
      assert.equal(entry.options.key ?? entry.options.id, id)
      const props = { ...entry.inject?.(), size: 16, active: false, view: 'page' }
      assert.ok(renderToStaticMarkup(React.createElement(entry.component, props)).length, name)
    }
    for (const dispose of disposers.reverse()) dispose()
    for (const name of Object.keys(children)) assert.equal(slots.entriesOfSlot(name).length, 0)
    close()
  })
}
