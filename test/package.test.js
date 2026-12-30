import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import MultiWallet, * as current from '@leofcoin/multi-wallet'
import * as compat from '@leofcoin/multi-wallet/pq-h3'
import * as compatAddress from '@leofcoin/multi-wallet/pq-h3-address'

test('secure password generation remains available', () => {
  assert.match(current.generateSecurePassword(), /^[A-Za-z0-9_-]{64}$/)
  assert.equal(current.generateSecurePassword(16).length,16)
  assert.throws(()=>current.generateSecurePassword(current.MIN_PASSWORD_LENGTH-1),/between 12 and 1024/)
  assert.throws(()=>current.generateSecurePassword(12.5),/between 12 and 1024/)
})

test('one canonical root wallet with exact compatibility aliases, no old API',async()=>{
  assert.equal(MultiWallet,current.MultiWallet)
  assert.equal(MultiWallet,current.PqWallet)
  assert.equal(MultiWallet,compat.PqH3Wallet)
  assert.equal(current.pqAddress,compatAddress.pqH3Address)
  assert.equal(current.PQ_PROFILE,compat.PQ_H3_PROFILE)
  assert.equal(current.PQ_NETWORK,'leofcoin:pq-research-h3')
  assert.equal(current.PQ_RECOVERY_FORMAT,'LFR4')
  assert.equal(current.PQ_ADDRESS_PREFIX,'lfc:')
  assert.equal(current.PQ_SIGNATURE_BYTES,4627)
  assert.equal(current.PQ_PUBLIC_KEY_BYTES,2592)
  assert.equal(Object.keys(current).some(key=>key.includes('H3')||key.includes('H2')),false)
  const wallet=new MultiWallet(0);try{assert.equal(wallet.network,current.PQ_NETWORK);assert.equal(typeof wallet.sign,'undefined');assert.equal(typeof wallet.paymentAddress,'undefined');assert.throws(()=>new MultiWallet('leofcoin:pq'))}finally{wallet.destroy()}
  for(const name of ['legacy','pq-h2','pq-wallet','encrypted-backup','recovery'])await assert.rejects(import('@leofcoin/multi-wallet/'+name),{code:'ERR_PACKAGE_PATH_NOT_EXPORTED'})
})

test('published package contains only the canonical PQ implementation',async()=>{
  const manifest=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'))
  assert.deepEqual(Object.keys(manifest.exports),['.','./pq-h3','./pq-h3-address'])
  assert.equal(Object.hasOwn(manifest.dependencies,'@leofcoin/multi-wallet-v9'),false)
  assert.equal(Object.hasOwn(manifest.dependencies,'@vandeurenglenn/base32'),false)
  const [packed]=JSON.parse(execFileSync('npm',['pack','--dry-run','--json','--ignore-scripts'],{cwd:fileURLToPath(new URL('..',import.meta.url)),encoding:'utf8'}))
  const files=packed.files.map(({path})=>path).sort()
  const expected=['LICENSE','README.md','package.json',...['index','wallet','address','signing','recovery','encrypted-backup','password','pq-h3-wallet','pq-h3-address'].flatMap(entry=>['js','d.ts'].map(ext=>`exports/${entry}.${ext}`))].sort()
  assert.deepEqual(files,expected)
  for(const file of files.filter(path=>path.endsWith('.js'))){const source=await readFile(new URL('../'+file,import.meta.url),'utf8');assert.doesNotMatch(source,/LFR2|LFR3|LFH2|LFPQ|lfc-pq1:|LFC-PQ1:|pq-h2-wallet/)}
  for(const file of ['pq-h3-wallet','pq-h3-address']){const source=await readFile(new URL(`../exports/${file}.js`,import.meta.url),'utf8');assert.match(source,/export \{/);assert.doesNotMatch(source,/class\s|function\s/);assert.ok(source.length<1000)}
})
