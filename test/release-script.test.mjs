import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildMarketIndex, collectRepoPluginEntry, mergePluginEntry, validateMarketIndex } from '../tools/market-index.mjs'
import { bumpVersion, parseReleaseArgs } from '../tools/release.mjs'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))

test('bumpVersion increments patch, minor, major, and accepts explicit SemVer', () => {
  assert.equal(bumpVersion('0.1.0', 'patch'), '0.1.1')
  assert.equal(bumpVersion('0.1.0', 'minor'), '0.2.0')
  assert.equal(bumpVersion('0.1.0', 'major'), '1.0.0')
  assert.equal(bumpVersion('0.1.0', '0.1.0'), '0.1.0')
  assert.equal(bumpVersion('0.1.0', '0.2.0-rc.1'), '0.2.0-rc.1')
})

test('bumpVersion rejects invalid versions and build metadata', () => {
  assert.throws(() => bumpVersion('0.1.0+local.1', 'patch'), /Invalid current version/)
  assert.throws(() => bumpVersion('0.1.0', 'v0.1.1'), /Invalid release target/)
  assert.throws(() => bumpVersion('0.1.0', '0.1.1+build.1'), /Invalid release target/)
  assert.throws(() => bumpVersion('0.1.0', 'next'), /Invalid release target/)
})

test('parseReleaseArgs handles defaults, forwarded separator, and flags', () => {
  assert.deepEqual(parseReleaseArgs([]), {
    target: 'patch',
    message: undefined,
    dryRun: false,
    push: true,
    help: false,
  })
  assert.deepEqual(parseReleaseArgs(['--', 'minor', '-m', 'feat: new badge', '--dry-run', '--no-push']), {
    target: 'minor',
    message: 'feat: new badge',
    dryRun: true,
    push: false,
    help: false,
  })
  assert.deepEqual(parseReleaseArgs(['0.1.0', '--message=feat: initial release']), {
    target: '0.1.0',
    message: 'feat: initial release',
    dryRun: false,
    push: true,
    help: false,
  })
  assert.throws(() => parseReleaseArgs(['--unknown']), /Unknown option/)
  assert.throws(() => parseReleaseArgs(['patch', 'minor']), /Unexpected extra argument/)
  assert.throws(() => parseReleaseArgs(['-m']), /Missing commit message/)
})

test('collectRepoPluginEntry builds valid format-1 entry for dsh-git-change', () => {
  const entry = collectRepoPluginEntry(repoRoot, {
    name: 'dsh-git-change',
    repoUrl: 'https://github.com/melo7up/dsh-git-change',
    author: 'melo7up',
  })
  assert.equal(entry.name, 'dsh-git-change')
  assert.ok(entry.title?.en && entry.title?.zh)
  assert.ok(entry.icon?.startsWith('data:image/svg+xml;base64,'))
  assert.ok(entry.versions.length >= 1)
  assert.ok(entry.versions.every((v) => v.source.type === 'git' && /^[0-9a-f]{40}$/.test(v.source.commit)))
  const index = buildMarketIndex(repoRoot)
  assert.equal(index.plugins.length, 1)
  assert.equal(index.plugins[0].name, 'dsh-git-change')
})

test('validateMarketIndex rejects invalid commit SHA, relative icon, and missing en title', () => {
  assert.throws(() => validateMarketIndex({
    format: 1,
    title: { zh: '只有中文' },
    plugins: [],
  }), /en/)

  assert.throws(() => validateMarketIndex({
    format: 1,
    title: { en: 'Test' },
    plugins: [{
      name: 'demo',
      icon: 'icon.svg',
      versions: [{
        version: '1.0.0',
        publishTimestamp: 1700000000,
        source: { type: 'git', url: 'https://github.com/a/b', commit: '0'.repeat(40) },
      }],
    }],
  }), /absolute HTTPS or inline data URL/)

  assert.throws(() => validateMarketIndex({
    format: 1,
    title: { en: 'Test' },
    plugins: [{
      name: 'demo',
      versions: [{
        version: '1.0.0',
        publishTimestamp: 1700000000,
        source: { type: 'git', url: 'https://github.com/a/b', commit: 'bad-sha' },
      }],
    }],
  }), /40-hex-digit SHA/)
})

test('mergePluginEntry replaces existing plugin in place and appends new plugins without dropping others', () => {
  const other = {
    name: 'other-plugin',
    versions: [{
      version: '1.0.0',
      publishTimestamp: 1700000000,
      source: { type: 'git', url: 'https://github.com/a/other', commit: 'a'.repeat(40) },
    }],
  }
  const initial = {
    format: 1,
    title: { en: 'Catalog' },
    plugins: [other],
  }
  const entry1 = {
    name: 'demo-plugin',
    versions: [{
      version: '1.0.0',
      publishTimestamp: 1700000001,
      source: { type: 'git', url: 'https://github.com/a/demo', commit: 'b'.repeat(40) },
    }],
  }
  const appended = mergePluginEntry(initial, entry1)
  assert.deepEqual(appended.plugins.map((p) => p.name), ['other-plugin', 'demo-plugin'])

  const entry2 = {
    name: 'demo-plugin',
    versions: [{
      version: '1.0.1',
      publishTimestamp: 1700000002,
      source: { type: 'git', url: 'https://github.com/a/demo', commit: 'c'.repeat(40) },
    }],
  }
  const replaced = mergePluginEntry(appended, entry2)
  assert.deepEqual(replaced.plugins.map((p) => p.name), ['other-plugin', 'demo-plugin'])
  assert.equal(replaced.plugins[0].versions[0].version, '1.0.0')
  assert.equal(replaced.plugins[1].versions[0].version, '1.0.1')
})
