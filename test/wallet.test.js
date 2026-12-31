import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash,createPrivateKey,createPublicKey,verify} from 'node:crypto'
import {hkdf} from '@noble/hashes/hkdf.js'
import {sha512} from '@noble/hashes/sha2.js'
import {PqH2Wallet} from '@leofcoin/multi-wallet-v9/pq-h2'
import {PqWallet,PQ_PROFILE,PQ_NETWORK,PQ_SCHEME,pqSignatureContext} from '@leofcoin/multi-wallet'
import {decodePqAddress,encodePqAddressDigest,pqAccountDigest,pqAddress,pqBoundPublicKey} from '@leofcoin/multi-wallet'
import {encodePqRecovery} from '../exports/recovery.js'
const chain='lfc-pq-research-h3:chain:'+'12'.repeat(64),other='lfc-pq-research-h3:chain:'+'34'.repeat(64),old='lfc-pq-research-h2:chain:'+'12'.repeat(64),password='test-fixture-only-password'
const seed=()=>new Uint8Array(64).fill(17)
const uvar=v=>{const a=[];while(v>=128){a.push(v%128|128);v=Math.floor(v/128)}a.push(v);return Buffer.from(a)}
const str=s=>{const b=Buffer.from(s);return Buffer.concat([Buffer.of(7),uvar(b.length),b])}
const magic=Buffer.of(0x4c,0x46,0x43,1),content=Buffer.concat([magic,Buffer.of(9,8),str("h3-transfer:v1"),Buffer.of(8,1,1)])
const frame=(profile=PQ_PROFILE,scope=chain)=>Buffer.concat([magic,Buffer.of(9,5),str(profile),str('signature:transaction'),str(scope),str(''),Buffer.of(8),uvar(content.length),content])
test('H3 compact checksum address is independently bound to full ML-DSA-87 public key',()=>{
 const w=PqWallet.fromSeed(seed(),3),v=PqWallet.fromSeed(seed(),4),legacy=PqH2Wallet.fromSeed(seed(),3)
 try{
  const a=w.selectedAccount,expected=createHash('sha3-384').update('leofcoin:pq-research-h3:account:ml-dsa87:sha3-384:v1\0').update(w.publicKey).digest()
  assert.equal(w.publicKey.length,2592);assert.equal(w.network,PQ_NETWORK);assert.equal(w.scheme,PQ_SCHEME);assert.equal(w.id,a)
  assert(a.startsWith("lfc:"));assert(a.length<=76&&a.length>=70);assert(legacy.selectedAccount.length>5000);assert.notEqual(a,v.selectedAccount)
  assert.deepEqual(Buffer.from(pqAccountDigest(w.publicKey)),expected);assert.deepEqual(Buffer.from(decodePqAddress(a)),expected)
  assert.equal(pqAddress(w.publicKey),a);assert.equal(encodePqAddressDigest(expected),a)
  assert.deepEqual(pqBoundPublicKey(a,w.publicKey),w.publicKey);assert.throws(()=>pqBoundPublicKey(a,v.publicKey));assert.throws(()=>pqBoundPublicKey(a,w.publicKey.subarray(1)))
  const bad=a.slice(0,-1)+(a.endsWith('1')?'2':'1');for(const wrong of [bad,a+'1','lfc3'+a.slice(4),'lfc:1'+a.slice(4),legacy.selectedAccount,' '+a,a.toUpperCase()])assert.throws(()=>decodePqAddress(wrong))
  for(const d of [Buffer.alloc(48),Buffer.alloc(48,255),Buffer.from('00'+'ab'.repeat(47),'hex')])assert.deepEqual(Buffer.from(decodePqAddress(encodePqAddressDigest(d))),d)
  const derived=hkdf(sha512,seed(),Buffer.from('leofcoin:ML-DSA-87:h3-research:key:v1'),Buffer.from(PQ_NETWORK+'\0'+3),32)
  try{
   assert.throws(()=>w.bindChainId(old));w.bindChainId(chain)
   const native=createPrivateKey({key:{kty:'AKP',alg:'ML-DSA-87',pub:Buffer.from(w.publicKey).toString('base64url'),priv:Buffer.from(derived).toString('base64url')},format:'jwk'})
   const pub=createPublicKey(native),signature=w.signPreimage('transaction',frame())
   assert.equal(signature.length,4627);assert.equal(verify(null,frame(),{key:pub,context:pqSignatureContext(chain)},signature),true)
   assert.throws(()=>w.signPreimage('transaction',frame('leofcoin:research:pq-hash-profile:sha3-512:ml-dsa87-pure:v1')))
   assert.throws(()=>w.signPreimage('transaction',frame(PQ_PROFILE,other)))
  }finally{derived.fill(0)}
  console.log('Compact address length:',a.length,'previous:',legacy.selectedAccount.length)
 }finally{w.destroy();v.destroy();legacy.destroy()}
})
test('new encrypted H3 profile and recovery are separate, no duplicated public identity',async()=>{
 const entropy=Buffer.alloc(32,23),phrase=encodePqRecovery(entropy,7)
 const a=new PqWallet(),b=new PqWallet(),c=new PqWallet(),h2=new PqH2Wallet(7),oldPhrase=await h2.generate()
 try{
  await assert.rejects(a.recover(oldPhrase));await a.recover(phrase);await b.recover(phrase);assert.equal(a.selectedAccount,b.selectedAccount)
  assert.equal(a.recoveryFormat,'LFR4');assert.equal(a.accountIndex,7);a.bindChainId(chain)
  const profile=await a.exportProfile(password);assert(!Object.hasOwn(profile,'walletId'));assert(!Object.hasOwn(profile,'publicKey'));assert.equal(profile.address,a.selectedAccount)
  await assert.rejects(c.importProfile(password,{...profile,address:'lfc3'+profile.address.slice(4)},chain));await assert.rejects(c.importProfile(password,{...profile,address:encodePqAddressDigest(Buffer.alloc(48))},chain));await assert.rejects(c.importProfile(password,profile,other));await assert.rejects(c.importProfile('wrong-password',profile,chain))
  await c.importProfile(password,JSON.stringify(profile),chain);assert.equal(c.selectedAccount,a.selectedAccount);await c.lock(password);assert(c.locked);assert.equal(c.selectedAccount,a.selectedAccount);await c.unlock(password);assert.equal(c.selectedAccount,a.selectedAccount)
  const freshH2=new PqH2Wallet();try{await assert.rejects(freshH2.recover(phrase));await assert.rejects(freshH2.importProfile(password,profile,old))}finally{freshH2.destroy()}
 }finally{[a,b,c,h2].forEach(w=>w.destroy());entropy.fill(0)}
})

test('H3 wallet accepts only typed admission and roster proof prefixes under the same chain scope',()=>{
 const w=PqWallet.fromSeed(seed(),4),contract='lfc-pq-research-h3:contract:'+'56'.repeat(64)
 const typed=(tag,count,code)=>{const n=Buffer.alloc(9);n[0]=4;n.writeDoubleBE(code??0,1);return Buffer.concat([magic,Buffer.of(9,count),str(tag),...(code===undefined?[]:[n]),Buffer.of(8,1,1)])}
 const scoped=(purpose,body,scope=chain,domain='')=>Buffer.concat([magic,Buffer.of(9,5),str(PQ_PROFILE),str('signature:'+purpose),str(scope),str(domain),Buffer.of(8),uvar(body.length),body])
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
 const w=PqWallet.fromSeed(seed(),4),a='pq-peer1:'+'ab'.repeat(64),b='pq-peer1:'+'cd'.repeat(64),challenge=Buffer.alloc(64,27)
 const derived=hkdf(sha512,seed(),Buffer.from('leofcoin:ML-DSA-87:h3-research:key:v1'),Buffer.from(PQ_NETWORK+'\0'+4),32)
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

test('gateway wallet proofs bind chain, role, owner, exact peers and fresh challenge, with typed transaction actions only',async()=>{
 const w=PqWallet.fromSeed(seed(),4),owner=PqWallet.fromSeed(seed(),5),a='pq-peer1:'+'ab'.repeat(64),b='pq-peer1:'+'cd'.repeat(64),challenge=Buffer.alloc(64,27)
 const {ml_dsa87}=await import('@noble/post-quantum/ml-dsa.js')
 const typed=(count,code)=>{const n=Buffer.alloc(9);n[0]=4;n.writeDoubleBE(code,1);const body=Buffer.concat([magic,Buffer.of(9,count),str('h3-gateway-access:v1'),n,Buffer.of(8,1,1)]);return Buffer.concat([magic,Buffer.of(9,5),str(PQ_PROFILE),str('signature:transaction'),str(chain),str(''),Buffer.of(8),uvar(body.length),body])}
 try{
  w.bindChainId(chain);owner.bindChainId(chain)
  for(const kind of [0,1,2])assert.equal(w.signPreimage('transaction',typed(8,kind)).length,4627)
  assert.throws(()=>w.signPreimage('transaction',typed(9,1)));assert.throws(()=>w.signPreimage('transaction',typed(8,3)))
  const frame=Buffer.concat([Buffer.from('LGW1'),Buffer.from(chain.slice(-128),'hex'),Buffer.from(a.slice(-128),'hex'),Buffer.from(b.slice(-128),'hex'),challenge,decodePqAddress(owner.selectedAccount),Buffer.of(1)])
  const sig=w.authorizeGatewayPeer('client',owner.selectedAccount,a,b,challenge),context=Buffer.from('Leofcoin:H3:gateway-peer:v1');assert.equal(sig.length,4627);assert(ml_dsa87.verify(sig,frame,w.publicKey,{context}))
  for(const index of [4,68,132,196,260,308]){const changed=Buffer.from(frame);changed[index]^=1;assert(!ml_dsa87.verify(sig,changed,w.publicKey,{context}))}
  assert.throws(()=>w.authorizeGatewayPeer('owner',owner.selectedAccount,a,b,challenge));assert.throws(()=>w.authorizeGatewayPeer('client',owner.selectedAccount,a,a,challenge));assert.throws(()=>w.authorizeGatewayPeer('client',owner.selectedAccount,a,b,challenge.subarray(1)))
  await w.lock(password);assert.throws(()=>w.authorizeGatewayPeer('client',owner.selectedAccount,a,b,challenge))
 }finally{w.destroy();owner.destroy()}
})

test('checkpoint typed validator purpose parses exactly 13 canonical fields and binds full state/next roster',async()=>{
 const wallets=Array.from({length:4},(_,i)=>PqWallet.fromSeed(seed(),11+i)).sort((a,b)=>a.selectedAccount<b.selectedAccount?-1:1),w=wallets[0],contract='lfc-pq-research-h3:contract:'+'56'.repeat(64),block='lfc-pq-research-h3:block:'+'78'.repeat(64)
 const bytes=x=>Buffer.concat([Buffer.of(8),uvar(x.length),x]),big=n=>Buffer.concat([Buffer.of(5),uvar(n)]),num=n=>{const b=Buffer.alloc(9);b[0]=4;b.writeDoubleBE(n,1);return b},array=fields=>Buffer.concat([magic,Buffer.of(9,fields.length),...fields]),keyArray=Buffer.concat([Buffer.of(9,4),...wallets.map(x=>bytes(Buffer.from(x.publicKey)))])
 const roster=epoch=>createHash('sha3-512').update(array([str('h3-roster:v1'),str(chain),big(epoch),keyArray])).digest('hex')
 const fields=[str('h3-post-state-checkpoint:v1'),str(chain),str('ab'.repeat(64)),big(7),str(block),big(1),str(roster(1)),str(roster(2)),keyArray,str('h3-state:v1'),num(200000),num(2),bytes(Buffer.alloc(64,27))]
 const frame=(body=array(fields),purpose='checkpoint',scope=chain,domain=contract)=>array([str(PQ_PROFILE),str('signature:'+purpose),str(scope),str(domain),bytes(body)])
 try{
  w.bindChainId(chain);const preimage=frame(),signature=w.signPreimage('checkpoint',preimage,contract),{ml_dsa87}=await import('@noble/post-quantum/ml-dsa.js')
  assert.equal(signature.length,4627);assert(ml_dsa87.verify(signature,preimage,w.publicKey,{context:pqSignatureContext(chain)}));assert(w.verifyPreimage('checkpoint',signature,preimage,contract))
  const changed=Buffer.from(preimage);changed[changed.length-1]^=1;assert(!w.verifyPreimage('checkpoint',signature,changed,contract))
  const replace=(index,value)=>array(fields.map((f,i)=>i===index?value:f))
  for(const body of [array(fields.slice(0,-1)),array([...fields,bytes(Buffer.of(0))]),replace(1,str(other)),replace(3,Buffer.of(5,0x87,0)),replace(4,str('invalid')),replace(7,str('00'.repeat(64))),replace(8,Buffer.concat([Buffer.of(9,4),...Array.from({length:4},()=>bytes(Buffer.from(w.publicKey)))])),replace(9,str('h3-state:v2')),replace(10,num(0)),replace(11,num(1)),replace(12,bytes(Buffer.alloc(63)))])assert.throws(()=>w.signPreimage('checkpoint',frame(body),contract))
  assert.throws(()=>w.signPreimage('checkpoint',frame(),undefined));assert.throws(()=>w.signPreimage('checkpoint',frame(undefined,'checkpoint',other),contract));assert.throws(()=>w.signPreimage('checkpoint',frame(undefined,'checkpoint',chain,other),contract));assert.throws(()=>w.signPreimage('transaction',frame(undefined,'transaction',chain,'')))
  await w.lock(password);assert.throws(()=>w.signPreimage('checkpoint',preimage,contract))
 }finally{wallets.forEach(x=>x.destroy())}
})
