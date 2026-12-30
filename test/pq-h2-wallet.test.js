import assert from 'node:assert/strict'
import test from 'node:test'
import {createPrivateKey,createPublicKey,sign,verify,createHash} from 'node:crypto'
import {hkdf} from '@noble/hashes/hkdf.js'
import {sha512} from '@noble/hashes/sha2.js'
import base58check from '@vandeurenglenn/base58check'
import {PqWallet} from '../exports/index.js'
import {PqH2Wallet,PQ_H2_PROFILE,PQ_H2_NETWORK,PQ_H2_SCHEME,PQ_H2_RECOVERY_FORMAT,PQ_H2_WALLET_PROFILE_FORMAT,pqH2SignatureContext} from '@leofcoin/multi-wallet/pq-h2'
import {encodePqRecovery,encodePqH2Recovery,decodePqRecovery,decodePqH2Recovery} from '../exports/pq-recovery.js'
const chain='lfc-pq-research-h2:chain:'+'12'.repeat(64), other='lfc-pq-research-h2:chain:'+'34'.repeat(64)
const contract='lfc-pq-research-h2:contract:'+'56'.repeat(64), otherContract='lfc-pq-research-h2:contract:'+'78'.repeat(64)
const oldChain='lfc:'+'12'.repeat(32), password='test-fixture-only-password'
const codes={transaction:0x746d,producer:0x626d,proposal:0x70726d,prevote:0x70766d,precommit:0x7063636d,"round-proposal":null}
const vu=v=>{const a=[];while(v>=128){a.push(v%128|128);v=Math.floor(v/128)}a.push(v);return Buffer.from(a)}
const str=s=>{const b=Buffer.from(s);return Buffer.concat([Buffer.of(7),vu(b.length),b])}
const magic=Buffer.of(0x4c,0x46,0x43,1)
const roundInner=(scope=chain,validator=contract,data=Buffer.concat([Buffer.of(5,0,5,1),str('lfc-pq-research-h2:block:'+'12'.repeat(64)),str('fixture'),Buffer.of(1,1),str('')]))=>
  Buffer.concat([magic,Buffer.of(9,11),str(PQ_H2_PROFILE),str('round-proposal:v1'),str(scope),str(validator),data])
const payload=(purpose,data)=>purpose==='round-proposal'?roundInner(chain,contract,data):Buffer.concat([vu(codes[purpose]),magic,data??Buffer.of(9,0)])
const vote=p=>['proposal','prevote','precommit','round-proposal'].includes(p)
const frame=(purpose,{scope=chain,validator=vote(purpose)?contract:'',profile=PQ_H2_PROFILE,data=payload(purpose)}={})=>
  Buffer.concat([magic,Buffer.of(9,5),str(profile),str('signature:'+purpose),str(scope),str(validator),Buffer.of(8),vu(data.length),data])
const wallet=(i=0)=>{const w=PqH2Wallet.fromSeed(new Uint8Array(64).fill(17),i);w.bindChainId(chain);return w}
test('distinct H2 key derivation, immutable own profile, no old digest API or old chain binding',async()=>{
  const seed=new Uint8Array(64).fill(17), a=PqH2Wallet.fromSeed(seed,3), b=PqWallet.fromSeed(seed,3)
  try {
    assert.equal(a.network,PQ_H2_NETWORK);assert.equal(a.scheme,PQ_H2_SCHEME);assert.equal(a.recoveryFormat,'LFR3')
    assert.notEqual(a.selectedAccount,b.selectedAccount);assert.match(a.id,/^lfc-pq-h2-research-id-v1-[0-9a-f]{128}$/)
    assert.equal(a.publicKey.length,2592);assert.equal(seed.every(v=>v===17),true)
    assert.equal('sign' in a,false);assert.equal('verify' in a,false)
    assert.throws(()=>{a.network='leofcoin:pq'})
    assert.throws(()=>a.bindChainId(oldChain),/Invalid H2/)
    assert.throws(()=>b.bindChainId(chain),/Invalid chain/)
    assert.throws(()=>a.signPreimage('transaction',frame('transaction')),/chain binding/)
    a.bindChainId(chain);a.bindChainId(chain)
    assert.throws(()=>a.bindChainId(other),/another chain/)
    assert.throws(()=>PqH2Wallet.fromSeed(seed,-1),/uint32/)
    assert.throws(()=>PqH2Wallet.fromSeed(seed.subarray(1)),/64-byte/)
  } finally {a.destroy();b.destroy();seed.fill(0)}
})
test('actual H2 wallet pure signatures independently interoperate with native ML-DSA-87 for all six purposes',()=>{
  const seed=new Uint8Array(64).fill(17), w=PqH2Wallet.fromSeed(seed,3)
  const derived=hkdf(sha512,seed,new TextEncoder().encode('leofcoin:ML-DSA-87:h2-research:key:v1'),
    new TextEncoder().encode(PQ_H2_NETWORK+'\0'+3),32)
  try {
    w.bindChainId(chain)
    const native=createPrivateKey({key:{kty:'AKP',alg:'ML-DSA-87',pub:Buffer.from(w.publicKey).toString('base64url'),priv:Buffer.from(derived).toString('base64url')},format:'jwk'})
    const nativePublic=createPublicKey(native)
    assert.equal(nativePublic.export({format:'jwk'}).pub,Buffer.from(w.publicKey).toString('base64url'))
    const context=pqH2SignatureContext(chain)
    for(const purpose of Object.keys(codes)){
      const message=frame(purpose),scope=vote(purpose)?contract:undefined
      const signature=w.signPreimage(purpose,message,scope)
      assert.equal(signature.length,4627)
      assert.equal(verify(null,message,{key:nativePublic,context},signature),true)
      const nativeSignature=sign(null,message,{key:native,context})
      assert.equal(w.verifyPreimage(purpose,nativeSignature,message,scope),true)
      assert.equal(w.verifyPreimage(purpose,signature,frame(purpose,{data:payload(purpose,Buffer.of(9,1,1))}),scope),false)
      assert.equal(verify(null,createHash('sha3-512').update(message).digest(),{key:nativePublic,context},signature),false)
      assert.equal(verify(null,message,{key:nativePublic,context:pqH2SignatureContext(other)},signature),false)
      assert.equal(verify(null,message,{key:nativePublic,context:Buffer.alloc(0)},signature),false)
    }
  } finally {derived.fill(0);seed.fill(0);w.destroy()}
})
test('strict H2 signature frame rejects wrong type/scope, malformed or oversized lengths and old digests',()=>{
  const w=wallet()
  try{
    const good=frame('transaction')
    const prefix=good.subarray(0,good.length-payload('transaction').length-1)
    for(const bad of [Buffer.alloc(32),Buffer.alloc(64),frame('transaction',{scope:other}),frame('transaction',{scope:oldChain}),
      frame('producer'),frame('transaction',{profile:'old'}),frame('transaction',{validator:contract}),
      frame('transaction',{data:payload('producer')}),frame('transaction',{data:Buffer.alloc(32)}),
      good.subarray(0,-1),Buffer.concat([good,Buffer.of(0)]),
      Buffer.concat([prefix,Buffer.of(payload('transaction').length|128,0),payload('transaction')]),
      Buffer.concat([prefix,Buffer.of(255,255,255,0),payload('transaction')]),
      frame('transaction',{data:Buffer.alloc(1024*1024+1)})]){
      assert.throws(()=>w.signPreimage('transaction',bad))
    }
    assert.throws(()=>w.signPreimage('transaction',good,contract),/Unexpected/)
    assert.throws(()=>w.signPreimage('proposal',frame('proposal')),/contract/)
    assert.throws(()=>w.signPreimage('proposal',frame('proposal'),otherContract),/frame/)
    assert.throws(()=>w.signPreimage('round-proposal',frame('round-proposal')),/contract/)
    for(const data of [payload('proposal'),roundInner(other,contract),roundInner(chain,otherContract),Buffer.concat([magic,Buffer.of(9,11),str(PQ_H2_PROFILE),str('wrong')])])
      assert.throws(()=>w.signPreimage('round-proposal',frame('round-proposal',{data}),contract),/inner/)
    assert.throws(()=>w.signPreimage('proposal',frame('proposal',{data:payload('round-proposal')}),contract),/inner/)
    assert.throws(()=>w.signPreimage('__proto__',good),/purpose/)
    assert.throws(()=>w.signPreimage('transaction',good.toString('hex')),/bounded/)
    assert.throws(()=>w.verifyPreimage('transaction',Buffer.alloc(32),good),/signature/)
  }finally{w.destroy()}
})
test('LFR3 recovery is version separated and reproducible; old LFR2 does not recover H2',async()=>{
  const entropy=new Uint8Array(32).fill(23), legacyPhrase=encodePqRecovery(entropy,9), h2Phrase=encodePqH2Recovery(entropy,9)
  assert.equal(PQ_H2_RECOVERY_FORMAT,'LFR3')
  assert.notEqual(h2Phrase,legacyPhrase);assert.equal(h2Phrase.split(' ').length,30)
  assert.throws(()=>decodePqRecovery(h2Phrase),/version/);assert.throws(()=>decodePqH2Recovery(legacyPhrase),/version/)
  const a=new PqH2Wallet(),b=new PqH2Wallet(),old=new PqWallet(),generated=new PqH2Wallet(4),restored=new PqH2Wallet()
  try {
    await assert.rejects(a.recover(legacyPhrase),/version/);await assert.rejects(old.recover(h2Phrase),/version/)
    await a.recover(h2Phrase);await b.recover(h2Phrase)
    assert.equal(a.accountIndex,9);assert.equal(a.id,b.id);assert.equal(a.selectedAccount,b.selectedAccount)
    await assert.rejects(a.recover(h2Phrase),/fresh/);await assert.rejects(a.generate(),/fresh/)
    const phrase=await generated.generate();await restored.recover(phrase)
    assert.equal(generated.id,restored.id);assert.equal(restored.accountIndex,4)
  } finally {for(const w of [a,b,old,generated,restored])w.destroy();entropy.fill(0)}
})
test('H2 encrypted profile and backup bind expected chain and identity, lock/restart preserve chain, old envelopes rejected',async()=>{
  const w=wallet(2), loaded=new PqH2Wallet(), wrong=new PqH2Wallet(), old=PqWallet.fromSeed(new Uint8Array(64).fill(17),2)
  const initial=w.selectedAccount, preimage=frame('transaction'), signature=w.signPreimage('transaction',preimage)
  try{
    const p=await w.exportProfile(password)
    assert.equal(p.format,PQ_H2_WALLET_PROFILE_FORMAT);assert.equal(p.network,PQ_H2_NETWORK);assert.equal(p.scheme,PQ_H2_SCHEME)
    assert.equal(p.chainId,chain)
    assert(!JSON.stringify(p).includes('11'.repeat(64)))
    await assert.rejects(wrong.importProfile(password,p,other),/chain/)
    await assert.rejects(wrong.importProfile('a'.repeat(1025),p,chain),/bounded/)
    const {data}=await base58check.decode(p.encryptedBackup)
    const aliased=await base58check.encode(data,Buffer.from('01'))
    await assert.rejects(wrong.import(password,aliased,chain),/Noncanonical/)
    const accessor={...p};Object.defineProperty(accessor,'walletId',{get:()=>p.walletId,enumerable:true})
    await assert.rejects(wrong.importProfile(password,accessor,chain),/record/)
    await assert.rejects(wrong.import(password,p.encryptedBackup,other),/chain/)
    await assert.rejects(wrong.importProfile(password,{...p,chainId:other},other),/chain/)
    await assert.rejects(wrong.importProfile(password,{...p,accountIndex:9},chain),/identity/)
    await assert.rejects(wrong.importProfile(password,{...p,walletId:'bad'},chain),/identity/)
    await assert.rejects(wrong.importProfile('incorrect-password-123',p,chain))
    assert.throws(()=>wrong.publicKey,/initialized/)
    await loaded.importProfile(password,JSON.stringify(p),chain)
    assert.equal(loaded.selectedAccount,initial);assert.equal(loaded.chainId,chain)
    assert.equal(loaded.verifyPreimage('transaction',signature,preimage),true)
    await assert.rejects(loaded.importProfile(password,p,chain),/fresh/)
    const oldBackup=await old.export(password)
    await assert.rejects(wrong.import(password,oldBackup,chain),/envelope/)
    const oldFresh=new PqWallet()
    try{await assert.rejects(oldFresh.import(password,p.encryptedBackup),/envelope/)}finally{oldFresh.destroy()}
    await w.lock(password)
    assert.equal(w.locked,true);assert.equal(w.chainId,chain)
    assert.throws(()=>w.signPreimage('transaction',preimage),/live/)
    assert.equal(w.verifyPreimage('transaction',signature,preimage),true)
    await assert.rejects(w.unlock('incorrect-password-123'));assert.equal(w.locked,true)
    await w.unlock(password);assert.equal(w.chainId,chain);assert.equal(w.selectedAccount,initial)
    assert.equal(w.verifyPreimage('transaction',w.signPreimage('transaction',preimage),preimage),true)
    assert.throws(()=>w.bindChainId(other),/another chain/)
  }finally{for(const z of [w,loaded,wrong,old])z.destroy()}
})
test('concurrent import/destroy cannot revive or replace H2 custody',async()=>{
  const w=wallet(), fresh=new PqH2Wallet(), destroyed=new PqH2Wallet()
  try {
    const p=await w.exportProfile(password)
    const results=await Promise.allSettled([fresh.importProfile(password,p,chain),fresh.importProfile(password,p,chain)])
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
    assert.equal(fresh.id,w.id)
    const pending=destroyed.importProfile(password,p,chain);destroyed.destroy()
    await assert.rejects(pending,/changed/)
    assert.throws(()=>destroyed.publicKey,/initialized/)
  }finally{w.destroy();fresh.destroy();destroyed.destroy()}
})
