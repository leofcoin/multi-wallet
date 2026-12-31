import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {ml_dsa87} from '@noble/post-quantum/ml-dsa.js'
import {PqWallet,PQ_PROFILE,pqSignatureContext,decodePqAddress} from '@leofcoin/multi-wallet'
const magic=Buffer.of(0x4c,0x46,0x43,1),chain='lfc-pq-research-h3:chain:'+'12'.repeat(64),other='lfc-pq-research-h3:chain:'+'34'.repeat(64)
const uvar=v=>{let n=BigInt(v);const a=[];while(n>=128n){a.push(Number(n&127n)|128);n>>=7n}a.push(Number(n));return Buffer.from(a)}
const bytes=v=>Buffer.concat([Buffer.of(8),uvar(v.length),v]),str=v=>{const b=Buffer.from(v);return Buffer.concat([Buffer.of(7),uvar(b.length),b])},big=v=>Buffer.concat([Buffer.of(5),uvar(v)]),num=v=>{const b=Buffer.alloc(9);b[0]=4;b.writeDoubleBE(v,1);return b},array=fields=>Buffer.concat([Buffer.of(9),uvar(fields.length),...fields]),value=fields=>Buffer.concat([magic,array(fields)]),nil=Buffer.of(1)
const scope=(purpose,body,chainId=chain,domain='')=>value([str(PQ_PROFILE),str('signature:'+purpose),str(chainId),str(domain),bytes(body)])
const escrow=createHash('sha3-384').update(value([str('h3-payment-escrow:v1'),str(chain)])).digest(),id=Buffer.alloc(64,7),exp=Date.UTC(2027,1,1)
test('wallet independently verifies exact payment receipt, payer/chain binding and signed nested proof',()=>{
 const p=PqWallet.fromSeed(Buffer.alloc(64,41),0),m=PqWallet.fromSeed(Buffer.alloc(64,42),0);p.bindChainId(chain);m.bindChainId(chain)
 try{
  const payer=decodePqAddress(p.selectedAccount),payee=decodePqAddress(m.selectedAccount),fields=[str('h3-payment-state:v1'),bytes(Buffer.from(chain.slice(-128),'hex')),bytes(escrow),bytes(id),bytes(payer),bytes(payee),big(100),num(exp),big(2),big(75)]
  const body=value(fields),frame=scope('payment-channel',body),sig=p.signPreimage('payment-channel',frame);assert.equal(sig.length,4627);assert(p.verifyPreimage('payment-channel',sig,frame));assert(ml_dsa87.verify(sig,frame,p.publicKey,{context:pqSignatureContext(chain)}));assert.throws(()=>m.signPreimage('payment-channel',frame));assert.throws(()=>p.signPreimage('transaction',scope('transaction',body)));assert.throws(()=>p.signPreimage('payment-channel',scope('payment-channel',body,other)))
  const replace=(i,x)=>value(fields.map((f,j)=>i===j?x:f));for(const bad of [replace(1,bytes(Buffer.alloc(64,0))),replace(2,bytes(Buffer.alloc(48,0))),replace(4,bytes(payee)),replace(6,big(0)),replace(7,num(-0)),replace(8,big(0)),replace(9,big(101)),replace(8,Buffer.of(5,0x82,0)),value([...fields,nil]),Buffer.concat([body,Buffer.of(0)])])assert.throws(()=>p.signPreimage('payment-channel',scope('payment-channel',bad)))
  const signed=value([str('h3-signed-payment-state:v1'),bytes(body),bytes(p.publicKey),bytes(sig)]),tx=(kind,from,channel,merchant,deposit,expiry,proof)=>value([str('h3-payment-channel:v1'),num(kind),bytes(from),channel,merchant,deposit,expiry,proof,num(1),num(2),array([])])
  const open=tx(0,payer,nil,bytes(payee),big(100),num(exp),nil);assert.equal(p.signPreimage('transaction',scope('transaction',open)).length,4627);assert.throws(()=>m.signPreimage('transaction',scope('transaction',open)))
  const challenge=tx(2,payee,bytes(id),nil,nil,nil,bytes(signed));assert.equal(m.signPreimage('transaction',scope('transaction',challenge)).length,4627);const corrupted=Buffer.from(signed);corrupted[corrupted.length-1]^=1;assert.throws(()=>m.signPreimage('transaction',scope('transaction',tx(2,payee,bytes(id),nil,nil,nil,bytes(corrupted)))));assert.throws(()=>m.signPreimage('transaction',scope('transaction',tx(2,payee,bytes(Buffer.alloc(64,8)),nil,nil,nil,bytes(signed)))));assert.throws(()=>m.signPreimage('transaction',scope('transaction',tx(2,payee,bytes(id),nil,nil,nil,nil))));assert.throws(()=>p.signPreimage('transaction',scope('transaction',tx(0,payer,nil,bytes(escrow),big(1),num(exp),nil))))
  assert.equal(p.signPreimage('transaction',scope('transaction',tx(1,payer,bytes(id),nil,nil,nil,nil))).length,4627);assert.equal(m.signPreimage('transaction',scope('transaction',tx(3,payee,bytes(id),nil,nil,nil,nil))).length,4627)
 }finally{p.destroy();m.destroy()}
})
test('wallet requires exact recurring mandate transaction frames and finite calendar/ranges',()=>{
 const p=PqWallet.fromSeed(Buffer.alloc(64,43),0),m=PqWallet.fromSeed(Buffer.alloc(64,44),0);p.bindChainId(chain);m.bindChainId(chain)
 try{
  const payer=decodePqAddress(p.selectedAccount),merchant=decodePqAddress(m.selectedAccount),start=Date.UTC(2027,0,31),expiry=Date.UTC(2028,0,31)
  const tx=(kind,from,payload,dependencies=[])=>scope('transaction',value([str('h3-payment-mandate:v1'),num(kind),bytes(from),array(payload),num(1),num(0),array(dependencies)]))
  const create=[bytes(merchant),big(10),big(100),num(start),num(expiry)];assert.equal(p.signPreimage('transaction',tx(0,payer,create)).length,4627);assert.throws(()=>m.signPreimage('transaction',tx(0,payer,create)));assert.throws(()=>p.signPreimage('transaction',tx(0,payer,[...create.slice(0,4),num(start)])));assert.throws(()=>p.signPreimage('transaction',tx(0,payer,[...create.slice(0,4),num(Date.UTC(2031,0,31))])));assert.throws(()=>p.signPreimage('transaction',tx(0,payer,[bytes(merchant),big(0),...create.slice(2)])));assert.throws(()=>p.signPreimage('transaction',tx(0,payer,[bytes(payer),...create.slice(1)])))
  assert.equal(m.signPreimage('transaction',tx(1,merchant,[bytes(id),num(2),big(10)])).length,4627);assert.throws(()=>m.signPreimage('transaction',tx(1,merchant,[bytes(id),num(36),big(10)])));assert.throws(()=>m.signPreimage('transaction',tx(1,merchant,[bytes(id),num(2),big(0)])));assert.throws(()=>m.signPreimage('transaction',tx(1,merchant,[bytes(id),num(2),big(10)],[bytes(id),bytes(id)])))
  assert.equal(p.signPreimage('transaction',tx(2,payer,[bytes(id)])).length,4627);assert.throws(()=>p.signPreimage('transaction',tx(2,payer,[bytes(id),nil])))
 }finally{p.destroy();m.destroy()}
})
