import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash,createPrivateKey,createPublicKey,verify} from 'node:crypto'
import {hkdf} from '@noble/hashes/hkdf.js'
import {sha512} from '@noble/hashes/sha2.js'
import {PqH2Wallet} from '../exports/pq-h2-wallet.js'
import {PqH3Wallet,PQ_H3_PROFILE,PQ_H3_NETWORK,PQ_H3_SCHEME,pqH3SignatureContext} from '@leofcoin/multi-wallet/pq-h3'
import {decodePqH3Address,encodePqH3AddressDigest,pqH3AccountDigest,pqH3Address,pqH3BoundPublicKey} from '@leofcoin/multi-wallet/pq-h3-address'
import {encodePqH2Recovery,decodePqH2Recovery,encodePqH3Recovery} from '../exports/pq-recovery.js'
const chain='lfc-pq-research-h3:chain:'+'12'.repeat(64),other='lfc-pq-research-h3:chain:'+'34'.repeat(64),old='lfc-pq-research-h2:chain:'+'12'.repeat(64),password='test-fixture-only-password'
const seed=()=>new Uint8Array(64).fill(17)
const uvar=v=>{const a=[];while(v>=128){a.push(v%128|128);v=Math.floor(v/128)}a.push(v);return Buffer.from(a)}
const str=s=>{const b=Buffer.from(s);return Buffer.concat([Buffer.of(7),uvar(b.length),b])}
const magic=Buffer.of(0x4c,0x46,0x43,1),content=Buffer.concat([magic,Buffer.of(9,8),str("h3-transfer:v1"),Buffer.of(8,1,1)])
const frame=(profile=PQ_H3_PROFILE,scope=chain)=>Buffer.concat([magic,Buffer.of(9,5),str(profile),str('signature:transaction'),str(scope),str(''),Buffer.of(8),uvar(content.length),content])
test('H3 compact checksum address is independently bound to full ML-DSA-87 public key',()=>{
 const w=PqH3Wallet.fromSeed(seed(),3),v=PqH3Wallet.fromSeed(seed(),4),legacy=PqH2Wallet.fromSeed(seed(),3)
 try{
  const a=w.selectedAccount,expected=createHash('sha3-384').update('leofcoin:pq-research-h3:account:ml-dsa87:sha3-384:v1\0').update(w.publicKey).digest()
  assert.equal(w.publicKey.length,2592);assert.equal(w.network,PQ_H3_NETWORK);assert.equal(w.scheme,PQ_H3_SCHEME);assert.equal(w.id,a)
  assert(a.startsWith("lfc:"));assert(a.length<=76&&a.length>=70);assert(legacy.selectedAccount.length>5000);assert.notEqual(a,v.selectedAccount)
  assert.deepEqual(Buffer.from(pqH3AccountDigest(w.publicKey)),expected);assert.deepEqual(Buffer.from(decodePqH3Address(a)),expected)
  assert.equal(pqH3Address(w.publicKey),a);assert.equal(encodePqH3AddressDigest(expected),a)
  assert.deepEqual(pqH3BoundPublicKey(a,w.publicKey),w.publicKey);assert.throws(()=>pqH3BoundPublicKey(a,v.publicKey));assert.throws(()=>pqH3BoundPublicKey(a,w.publicKey.subarray(1)))
  const bad=a.slice(0,-1)+(a.endsWith('1')?'2':'1');for(const wrong of [bad,a+'1','lfc3'+a.slice(4),'lfc:1'+a.slice(4),legacy.selectedAccount,' '+a,a.toUpperCase()])assert.throws(()=>decodePqH3Address(wrong))
  for(const d of [Buffer.alloc(48),Buffer.alloc(48,255),Buffer.from('00'+'ab'.repeat(47),'hex')])assert.deepEqual(Buffer.from(decodePqH3Address(encodePqH3AddressDigest(d))),d)
  const derived=hkdf(sha512,seed(),Buffer.from('leofcoin:ML-DSA-87:h3-research:key:v1'),Buffer.from(PQ_H3_NETWORK+'\0'+3),32)
  try{
   assert.throws(()=>w.bindChainId(old));w.bindChainId(chain)
   const native=createPrivateKey({key:{kty:'AKP',alg:'ML-DSA-87',pub:Buffer.from(w.publicKey).toString('base64url'),priv:Buffer.from(derived).toString('base64url')},format:'jwk'})
   const pub=createPublicKey(native),signature=w.signPreimage('transaction',frame())
   assert.equal(signature.length,4627);assert.equal(verify(null,frame(),{key:pub,context:pqH3SignatureContext(chain)},signature),true)
   assert.throws(()=>w.signPreimage('transaction',frame('leofcoin:research:pq-hash-profile:sha3-512:ml-dsa87-pure:v1')))
   assert.throws(()=>w.signPreimage('transaction',frame(PQ_H3_PROFILE,other)))
  }finally{derived.fill(0)}
  console.log('Compact address length:',a.length,'previous:',legacy.selectedAccount.length)
 }finally{w.destroy();v.destroy();legacy.destroy()}
})
test('new encrypted H3 profile and recovery are separate, no duplicated public identity',async()=>{
 const entropy=Buffer.alloc(32,23),phrase=encodePqH3Recovery(entropy,7),oldPhrase=encodePqH2Recovery(entropy,7)
 const a=new PqH3Wallet(),b=new PqH3Wallet(),c=new PqH3Wallet(),h2=new PqH2Wallet()
 try{
  await assert.rejects(a.recover(oldPhrase));assert.throws(()=>decodePqH2Recovery(phrase));await a.recover(phrase);await b.recover(phrase);assert.equal(a.selectedAccount,b.selectedAccount)
  assert.equal(a.recoveryFormat,'LFR4');assert.equal(a.accountIndex,7);a.bindChainId(chain)
  const profile=await a.exportProfile(password);assert(!Object.hasOwn(profile,'walletId'));assert(!Object.hasOwn(profile,'publicKey'));assert.equal(profile.address,a.selectedAccount)
  await assert.rejects(c.importProfile(password,{...profile,address:'lfc3'+profile.address.slice(4)},chain));await assert.rejects(c.importProfile(password,{...profile,address:encodePqH3AddressDigest(Buffer.alloc(48))},chain));await assert.rejects(c.importProfile(password,profile,other));await assert.rejects(c.importProfile('wrong-password',profile,chain))
  await c.importProfile(password,JSON.stringify(profile),chain);assert.equal(c.selectedAccount,a.selectedAccount);await c.lock(password);assert(c.locked);assert.equal(c.selectedAccount,a.selectedAccount);await c.unlock(password);assert.equal(c.selectedAccount,a.selectedAccount)
  await assert.rejects(h2.recover(phrase));await assert.rejects(h2.importProfile(password,profile,old))
 }finally{[a,b,c,h2].forEach(w=>w.destroy());entropy.fill(0)}
})

test('H3 wallet accepts only typed admission and roster proof prefixes under the same chain scope',()=>{
 const w=PqH3Wallet.fromSeed(seed(),4),contract='lfc-pq-research-h3:contract:'+'56'.repeat(64)
 const typed=(tag,count,code)=>{const n=Buffer.alloc(9);n[0]=4;n.writeDoubleBE(code??0,1);return Buffer.concat([magic,Buffer.of(9,count),str(tag),...(code===undefined?[]:[n]),Buffer.of(8,1,1)])}
 const scoped=(purpose,body,scope=chain,domain='')=>Buffer.concat([magic,Buffer.of(9,5),str(PQ_H3_PROFILE),str('signature:'+purpose),str(scope),str(domain),Buffer.of(8),uvar(body.length),body])
 try{
  w.bindChainId(chain)
  assert.equal(w.signPreimage('transaction',scoped('transaction',typed('h3-deploy:v1',7))).length,4627)
  assert.throws(()=>w.signPreimage('transaction',scoped('transaction',typed('h3-deploy:v1',8))))
  assert.throws(()=>w.signPreimage('transaction',scoped('transaction',typed('h3-deploy:v1',7),other)))
  assert.throws(()=>w.signPreimage('transaction',scoped('transaction',typed('h3-deploy:v2',7))))
  for(const kind of [0,1,2])assert.equal(w.signPreimage('transaction',scoped('transaction',typed('h3-admission:v1',6,kind))).length,4627)
  assert.throws(()=>w.signPreimage('transaction',scoped('transaction',typed('h3-admission:v1',6,3))))
  assert.throws(()=>w.signPreimage('transaction',scoped('transaction',typed('h3-admission:v1',7,0))))
  assert.throws(()=>w.signPreimage('transaction',scoped('transaction',typed('h3-admission:v1',6,0),other)))
  for(const [purpose,tag,count,kind] of [['producer','h3-block:v1',7],['proposal','h3-vote:v1',7,0],['prevote','h3-vote:v1',7,1],['precommit','h3-vote:v1',7,2],['round-proposal','h3-round-proposal:v1',8]]){
   const vote=purpose!=='producer',domain=vote?contract:''
   assert.equal(w.signPreimage(purpose,scoped(purpose,typed(tag,count,kind),chain,domain),vote?contract:undefined).length,4627)
   assert.throws(()=>w.signPreimage(purpose,scoped(purpose,typed(tag,count+1,kind),chain,domain),vote?contract:undefined))
  }
 }finally{w.destroy()}
})

test('H3 validator peer challenge is typed, chain-bound, and refuses malformed endpoints',async()=>{
 const w=PqH3Wallet.fromSeed(seed(),4),a='pq-peer1:'+'ab'.repeat(64),b='pq-peer1:'+'cd'.repeat(64),challenge=Buffer.alloc(64,27)
 const derived=hkdf(sha512,seed(),Buffer.from('leofcoin:ML-DSA-87:h3-research:key:v1'),Buffer.from(PQ_H3_NETWORK+'\0'+4),32)
 try{
  w.bindChainId(chain)
  const privateKey=createPrivateKey({key:{kty:'AKP',alg:'ML-DSA-87',pub:Buffer.from(w.publicKey).toString('base64url'),priv:Buffer.from(derived).toString('base64url')},format:'jwk'})
  const pub=createPublicKey(privateKey),context=Buffer.from('Leofcoin:H3:validator-peer:v1')
  const preimage=Buffer.concat([Buffer.from('LVP1'),Buffer.from(chain.slice(-128),'hex'),Buffer.from(a.slice(-128),'hex'),Buffer.from(b.slice(-128),'hex'),challenge])
  const sig=w.authorizeValidatorPeer(a,b,challenge);assert.equal(sig.length,4627);assert.equal(verify(null,preimage,{key:pub,context},sig),true)
  const changed=Buffer.from(preimage);changed[changed.length-1]^=1;assert.equal(verify(null,changed,{key:pub,context},sig),false)
  for(const [x,y,n] of [[a,a,challenge],['invalid',b,challenge],[a,b,challenge.subarray(1)]])assert.throws(()=>w.authorizeValidatorPeer(x,y,n))
  await w.lock(password);assert.throws(()=>w.authorizeValidatorPeer(a,b,challenge))
 }finally{derived.fill(0);w.destroy()}
})
