import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { ml_dsa87 } from '@noble/post-quantum/ml-dsa.js'
import { ml_kem1024 } from '@noble/post-quantum/ml-kem.js'
import QRCode from 'qrcode'
import jsQR from 'jsqr'
import MultiWallet,{ PqWallet,PQ_PROFILE,pqSignatureContext } from '@leofcoin/multi-wallet'
import { PqH3Wallet as V9Wallet } from '@leofcoin/multi-wallet-v9/pq-h3'
import { PqH2Wallet as OldH2 } from '@leofcoin/multi-wallet-v9/pq-h2'
import { PqWallet as OldPQ } from '@leofcoin/multi-wallet-v9'

const require=createRequire(import.meta.url)
const {PNG}=createRequire(require.resolve('qrcode'))('pngjs')
const chain='lfc-pq-research-h3:chain:'+'12'.repeat(64),other='lfc-pq-research-h3:chain:'+'34'.repeat(64),contract='lfc-pq-research-h3:contract:'+'56'.repeat(64)
const password='synthetic-cross-version-password'
const uvar=v=>{const a=[];while(v>=128){a.push(v%128|128);v=Math.floor(v/128)}a.push(v);return Buffer.from(a)}
const str=s=>{const b=Buffer.from(s);return Buffer.concat([Buffer.of(7),uvar(b.length),b])}
const magic=Buffer.of(0x4c,0x46,0x43,1)
const typed=(tag,count,code)=>{const n=Buffer.alloc(9);n[0]=4;n.writeDoubleBE(code??0,1);return Buffer.concat([magic,Buffer.of(9,count),str(tag),...(code===undefined?[]:[n]),Buffer.of(8,1,1)])}
const scoped=(purpose,body,domain='')=>Buffer.concat([magic,Buffer.of(9,5),str(PQ_PROFILE),str('signature:'+purpose),str(chain),str(domain),Buffer.of(8),uvar(body.length),body])

// The current CLI puts the normalized encrypted profile JSON into a PNG QR.
// This decodes the real PNG pixels, not merely a simulated string round trip.
async function qrPayload(profile){
  const payload=JSON.stringify(profile);assert(Buffer.byteLength(payload)<=1800)
  const raster=PNG.sync.read(await QRCode.toBuffer(payload,{type:'png',errorCorrectionLevel:'M',margin:4,scale:6}))
  const result=jsQR(new Uint8ClampedArray(raster.data),raster.width,raster.height,{inversionAttempts:'dontInvert'})
  assert.equal(result?.data,payload)
  return result.data
}

test('v9 and v10 derive identical keys and recover the same LFR4 phrases both ways',async t=>{
  const seed=new Uint8Array(64).fill(39),old=V9Wallet.fromSeed(seed,17),current=PqWallet.fromSeed(seed,17)
  t.after(()=>{seed.fill(0);old.destroy();current.destroy()})
  assert.equal(old.selectedAccount,current.selectedAccount);assert.deepEqual(old.publicKey,current.publicKey)
  for(const [Writer,Reader] of [[V9Wallet,MultiWallet],[MultiWallet,V9Wallet]]){
    const sender=new Writer(23),receiver=new Reader()
    try{const phrase=await sender.generate();assert.equal(phrase.split(' ').length,30);await receiver.recover(phrase);assert.equal(receiver.accountIndex,23);assert.equal(receiver.selectedAccount,sender.selectedAccount);assert.deepEqual(receiver.publicKey,sender.publicKey)}
    finally{sender.destroy();receiver.destroy()}
  }
})

test('actual encrypted profile PNG QR backup restores across v9/v10 both ways',async t=>{
  const old=V9Wallet.fromSeed(new Uint8Array(64).fill(47),27),latest=new MultiWallet(),roundtrip=new V9Wallet(),wrong=new MultiWallet()
  t.after(()=>[old,latest,roundtrip,wrong].forEach(w=>w.destroy()))
  old.bindChainId(chain)
  const v9Profile=await old.exportProfile(password),qr9=await qrPayload(v9Profile)
  await assert.rejects(wrong.importProfile('wrong-password',qr9,chain));assert.throws(()=>wrong.publicKey)
  await assert.rejects(wrong.importProfile(password,qr9,other));assert.throws(()=>wrong.publicKey)
  await latest.importProfile(password,qr9,chain)
  assert.equal(latest.selectedAccount,old.selectedAccount);assert.deepEqual(latest.publicKey,old.publicKey);assert.equal(latest.accountIndex,27)
  const v10Profile=await latest.exportProfile(password),qr10=await qrPayload(v10Profile)
  assert.deepEqual(Object.keys(v10Profile),Object.keys(v9Profile));assert.equal(v10Profile.address,v9Profile.address);assert.equal(v10Profile.format,v9Profile.format)
  assert.notEqual(v10Profile.encryptedBackup,v9Profile.encryptedBackup,'fresh random salt/IV')
  await roundtrip.importProfile(password,qr10,chain)
  assert.equal(roundtrip.selectedAccount,old.selectedAccount);assert.deepEqual(roundtrip.publicKey,old.publicKey)
  await latest.lock(password);assert(latest.locked);await assert.rejects(latest.unlock('wrong-password'));assert(latest.locked);await latest.unlock(password);assert.equal(latest.selectedAccount,old.selectedAccount)
  await roundtrip.lock(password);assert(roundtrip.locked);await roundtrip.unlock(password);assert.equal(roundtrip.selectedAccount,old.selectedAccount)
  const direct=new MultiWallet();try{await direct.import(password,v9Profile.encryptedBackup,chain);assert.equal(direct.selectedAccount,old.selectedAccount)}finally{direct.destroy()}
})

test('all typed transaction, block, validator and chat proofs interoperate without any new signing API',t=>{
  const seed=new Uint8Array(64).fill(13),old=V9Wallet.fromSeed(seed,8),latest=MultiWallet.fromSeed(seed,8)
  seed.fill(0);t.after(()=>{old.destroy();latest.destroy()});old.bindChainId(chain);latest.bindChainId(chain)
  for(const [purpose,tag,count,kind] of [
    ['transaction','h3-transfer:v1',8],['transaction','h3-deploy:v1',7],
    ...[0,1,2].map(kind=>['transaction','h3-admission:v1',6,kind]),
    ['producer','h3-block:v1',6],['producer','h3-block:v1',7],
    ['proposal','h3-vote:v1',6,0],['prevote','h3-vote:v1',7,1],['precommit','h3-vote:v1',7,2],['round-proposal','h3-round-proposal:v1',8],
  ]){
    const validator=['proposal','prevote','precommit','round-proposal'].includes(purpose)?contract:undefined
    const frame=scoped(purpose,typed(tag,count,kind),validator??'')
    const a=old.signPreimage(purpose,frame,validator),b=latest.signPreimage(purpose,frame,validator)
    assert.equal(latest.verifyPreimage(purpose,a,frame,validator),true);assert.equal(old.verifyPreimage(purpose,b,frame,validator),true)
    assert(ml_dsa87.verify(b,frame,old.publicKey,{context:pqSignatureContext(chain)}))
  }
  assert.equal(typeof latest.sign,'undefined');assert.throws(()=>latest.signPreimage('transaction',new Uint8Array(32)))
  const local='pq-peer1:'+'ab'.repeat(64),remote='pq-peer1:'+'cd'.repeat(64),challenge=Buffer.alloc(64,27)
  const peerFrame=Buffer.concat([Buffer.from('LVP1'),Buffer.from(chain.slice(-128),'hex'),Buffer.from(local.slice(-128),'hex'),Buffer.from(remote.slice(-128),'hex'),challenge])
  for(const signer of [old,latest])assert(ml_dsa87.verify(signer.authorizeValidatorPeer(local,remote,challenge),peerFrame,old.publicKey,{context:Buffer.from('Leofcoin:H3:validator-peer:v1')}))
  const deviceSigning=ml_dsa87.keygen(),deviceEncryption=ml_kem1024.keygen()
  try{
    const issued=Date.now(),expires=issued+60000,header=Buffer.alloc(16);header.writeBigUInt64BE(BigInt(issued));header.writeBigUInt64BE(BigInt(expires),8)
    const chatFrame=Buffer.concat([Buffer.from('LHC1'),Buffer.from(chain.slice(-128),'hex'),header,deviceSigning.publicKey,deviceEncryption.publicKey])
    for(const signer of [old,latest])assert(ml_dsa87.verify(signer.authorizeChatDevice(deviceSigning.publicKey,deviceEncryption.publicKey,issued,expires),chatFrame,old.publicKey,{context:Buffer.from('Leofcoin:H3:chat-device:v1')}))
  }finally{deviceSigning.secretKey.fill(0);deviceEncryption.secretKey.fill(0)}
})

test('obsolete LFR2/LFR3, older wallets and mismatched compact prefix fail closed',async t=>{
  const oldPQ=new OldPQ(),oldH2=new OldH2(),current=new MultiWallet();t.after(()=>[oldPQ,oldH2,current].forEach(w=>w.destroy()))
  const lfr2=await oldPQ.generate(),lfr3=await oldH2.generate()
  await assert.rejects(current.recover(lfr2));await assert.rejects(current.recover(lfr3));assert.throws(()=>current.publicKey)
  oldPQ.bindChainId('lfc:'+'12'.repeat(32));oldH2.bindChainId('lfc-pq-research-h2:chain:'+'12'.repeat(64))
  for(const old of [oldPQ,oldH2]){
    const profile=await old.exportProfile(password)
    await assert.rejects(current.importProfile(password,profile,chain))
    await assert.rejects(current.import(password,profile.encryptedBackup,chain))
    assert.throws(()=>current.publicKey)
  }
})
