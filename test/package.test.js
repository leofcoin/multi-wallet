import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { generateSecurePassword, MIN_PASSWORD_LENGTH } from '../exports/index.js'

test('secure password generation remains available', () => {
  assert.match(generateSecurePassword(), /^[A-Za-z0-9_-]{64}$/)
  assert.equal(generateSecurePassword(16).length, 16)
  assert.throws(() => generateSecurePassword(MIN_PASSWORD_LENGTH - 1), /between 12 and 1024/)
  assert.throws(() => generateSecurePassword(12.5), /between 12 and 1024/)
})

test('the published package exposes only the PQ wallet', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.deepEqual(Object.keys(manifest.exports), ['.', './pq-h2', './pq-h3', './pq-h3-address'])
  await assert.rejects(import('@leofcoin/multi-wallet/legacy'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
  const [packed] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8'
  }))
  const files = packed.files.map(({ path }) => path)
  for (const entry of ['index', 'password', 'pq-recovery', 'pq-wallet', 'pq-h2-wallet', 'pq-h2-signing', 'pq-h3-wallet', 'pq-h3-signing', 'pq-h3-address'])
    for (const extension of ['js', 'd.ts'])
      assert.ok(files.includes(`exports/${entry}.${extension}`), entry)
  assert.ok(files.every(path => !/^exports\/(?:legacy|hd-|multi-node|networks|testnets)/.test(path)))
})
