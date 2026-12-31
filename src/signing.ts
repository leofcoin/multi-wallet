import {sha3_384,sha3_512} from '@noble/hashes/sha3.js';
import {bytesToHex,hexToBytes} from '@noble/hashes/utils.js';
import {pqAddress,decodePqAddress,pqAccountDigest} from './address.js';
import {ml_dsa87} from '@noble/post-quantum/ml-dsa.js';
/** Exact research-only full-preimage frame. Not a general application decoder. */
export const PQ_PROFILE = "leofcoin:research:pq-h3:sha3-512:account-sha3-384:ml-dsa87-pure:v1";
export const PQ_NETWORK = "leofcoin:pq-research-h3";
export const PQ_SCHEME = "ML-DSA-87:pure:h3-research:v1";
const utf8 = new TextEncoder();
const magic = Uint8Array.of(0x4c, 0x46, 0x43, 1);
const MAX_CONTENT = 1024 * 1024;
// Exact H3 direct binary frame discriminants, independently matched against
// the actual project serializer and native signatures in integration tests.
const messageCodes = Object.freeze({
  transaction: ["h3-transfer:v1", 8],
  producer: ["h3-block:v1", 6],
  proposal: ["h3-vote:v1", 6, 0],
  prevote: ["h3-vote:v1", 6, 1],
  precommit: ["h3-vote:v1", 6, 2],
  "round-proposal": ["h3-round-proposal:v1", 7],
  checkpoint: ["h3-post-state-checkpoint:v1", 13],
  "payment-channel": ["h3-payment-state:v1", 10]
} as const);
export type PqPurpose = keyof typeof messageCodes;

function assertId(value: unknown, kind: "chain" | "contract" | "block"): asserts value is string {
  const prefix = "lfc-pq-research-h3:" + kind + ":";
  if (typeof value !== "string" || value.length !== prefix.length + 128 ||
      !value.startsWith(prefix) || !/^[0-9a-f]{128}$/.test(value.slice(prefix.length)))
    throw new TypeError("Invalid H3 research " + kind + " ID");
}
export function assertPqChainId(value: unknown): asserts value is string { assertId(value, "chain"); }
export function pqSignatureContext(chainId: string): Uint8Array {
  assertPqChainId(chainId);
  const bytes = utf8.encode("Leofcoin:research:h3:ML-DSA-87:pure:v1:" + chainId);
  if (bytes.length > 255) throw new TypeError("Invalid H3 context length");
  return bytes;
}
function uvar(value: number): number[] {
  const bytes: number[] = [];
  while (value >= 128) { bytes.push(value % 128 | 128); value = Math.floor(value / 128); }
  bytes.push(value);
  return bytes;
}
function stringField(value: string): number[] {
  const bytes = utf8.encode(value);
  return [7, ...uvar(bytes.length), ...bytes];
}

/**
 * Match the complete fixed canonical LFC1 array prefix byte-for-byte, using
 * independently expected purpose/chain/validator contract. Only the single
 * bounded variable bytes field is parsed; the wallet does not deserialize
 * application objects or decide authorization/transaction semantics.
 */
export function snapshotPqSigningFrame(purpose: PqPurpose, chainId: string,
  preimage: Uint8Array, validatorContract?: string, selectedAccount?: string): Uint8Array {
  assertPqChainId(chainId);
  if (typeof purpose !== "string" || !Object.hasOwn(messageCodes, purpose))
    throw new TypeError("Invalid H3 signature purpose");
  const isVote = purpose === "proposal" || purpose === "prevote" || purpose === "precommit" || purpose === "round-proposal" || purpose === "checkpoint";
  if (isVote) assertId(validatorContract, "contract");
  else if (validatorContract !== undefined) throw new TypeError("Unexpected H3 validator scope");
  if (!(preimage instanceof Uint8Array) || preimage.length > MAX_CONTENT + 1024 || preimage.length === 0)
    throw new TypeError("Invalid bounded H3 preimage");
  const snap = Uint8Array.from(preimage);
  const prefix = [...magic, 9, 5, ...stringField(PQ_PROFILE), ...stringField("signature:" + purpose),
    ...stringField(chainId), ...stringField(isVote ? validatorContract! : ""), 8];
  if (snap.length <= prefix.length || !prefix.every((byte, index) => snap[index] === byte))
    throw new TypeError("Noncanonical or mismatching H3 signing frame");
  let offset = prefix.length, length = 0, finished = false;
  for (let index = 0; index < 3; index++) {
    if (offset >= snap.length) throw new TypeError("Truncated H3 signing frame");
    const b = snap[offset++];
    length += (b & 127) * 128 ** index;
    if (b < 128) {
      if (index > 0 && b === 0) throw new TypeError("Noncanonical H3 content length");
      finished = true; break;
    }
  }
  if (!finished || length < 1 || length > MAX_CONTENT || snap.length - offset !== length)
    throw new TypeError("Invalid H3 content length");
  // The new justified proposal binds its exact valid-round proof and
  // coordinates in a distinct LFC1 envelope. Only the fixed inner scope
  // prefix is recognized here; application consensus verifies the proof.
  if(purpose === "checkpoint") {
    validateCheckpointDescriptor(snap.subarray(offset),chainId);
    return snap;
  }
  if(purpose === "payment-channel") {
    validatePaymentState(snap.subarray(offset),chainId,selectedAccount);
    return snap;
  }
  if(purpose === "transaction") {
    const inner=snap.subarray(offset);
    if(startsWith(inner,[...magic,9,11,...stringField('h3-payment-channel:v1')])) {
      validatePaymentTransaction(inner,chainId,selectedAccount);return snap;
    }
    if(startsWith(inner,[...magic,9,7,...stringField('h3-payment-mandate:v1')])) {
      validateMandateTransaction(inner,chainId,selectedAccount);return snap;
    }
  }
  const shape=messageCodes[purpose];
  type Shape=readonly [string,number,number?];
  // Admission actions have their own bounded, typed discriminator. For the
  // separately pinned admission chain, roster proofs add exactly one field
  // to the existing proof shape. The chain and validator contract remain
  // bound by the unchanged outer signing domain; legacy execution rejects
  // the new inner forms. Nothing enables generic signing.
  const shapes:Shape[]=purpose==="transaction"
    ?[shape,["h3-admission:v1",6,0],["h3-admission:v1",6,1],["h3-admission:v1",6,2],["h3-deploy:v1",7],["h3-gateway-access:v1",8,0],["h3-gateway-access:v1",8,1],["h3-gateway-access:v1",8,2]]
    :[shape,[shape[0],shape[1]+1,shape.length===3?shape[2]:undefined]];
  const matches=shapes.some(candidate=>{
    const messagePrefix=[...magic,9,candidate[1],...stringField(candidate[0])];
    if(candidate[2]!==undefined){
      const n=new Uint8Array(8);new DataView(n.buffer).setFloat64(0,candidate[2],false);messagePrefix.push(4,...n);
    }
    return length>messagePrefix.length&&messagePrefix.every((byte,index)=>snap[offset+index]===byte);
  });
  if(!matches)throw new TypeError("Wrong H3 inner message codec or version");
  return snap;
}

/** Independently parse exactly the new fixed checkpoint descriptor, never a
 * generic binary decoder or prefix-only signing escape. Old preimages remain
 * byte-for-byte unchanged. Quorum/candidate state authorization stays with
 * the actual ledger and anti-equivocation journal. */
function validateCheckpointDescriptor(input:Uint8Array,chainId:string){
  const fail=()=>{throw new TypeError('Invalid canonical H3 checkpoint descriptor')};let at=0;
  const take=(n:number)=>{if(!Number.isSafeInteger(n)||n<0||at+n>input.length)fail();const b=input.subarray(at,at+n);at+=n;return b};
  const literal=(bytes:Uint8Array|number[])=>{const b=take(bytes.length);if(!bytes.every((x,i)=>x===b[i]))fail()};
  const varint=(max:bigint)=>{let n=0n;for(let i=0;i<8;i++){const b=take(1)[0];n|=BigInt(b&127)<<BigInt(7*i);if(n>max)fail();if(b<128){if(i>0&&b===0)fail();return n}}return fail()};
  const string=()=>{literal([7]);const n=Number(varint(256n)),b=take(n);try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b)}catch{return fail()}};
  const bigint=()=>{literal([5]);return varint(BigInt(Number.MAX_SAFE_INTEGER)-1n)};
  const bytes=(length:number)=>{literal([8]);if(varint(BigInt(length))!==BigInt(length))fail();return take(length)};
  const integer=(max:number)=>{literal([4]);const b=take(8),n=new DataView(b.buffer,b.byteOffset,b.byteLength).getFloat64(0,false);if(!Number.isSafeInteger(n)||n<1||n>max)fail();return n};
  const digest=()=>{const v=string();if(!/^[0-9a-f]{128}$/.test(v))fail();return v};
  literal([...magic,9,13]);if(string()!=='h3-post-state-checkpoint:v1'||string()!==chainId)fail();digest();const height=bigint();const block=string();assertId(block,'block');const epoch=bigint();if(height===0n||epoch>height)fail();digest();const nextDigest=digest();literal([9,4]);
  const keys:Uint8Array[]=[];let prior='';for(let i=0;i<4;i++){const key=bytes(2592),account=pqAddress(key);if(account<=prior)fail();prior=account;keys.push(key)}
  if(string()!=='h3-state:v1')fail();const length=integer(0xffffffff*128*1024),count=integer(0xffffffff);if(count!==Math.ceil(length/(128*1024)))fail();bytes(64);if(at!==input.length)fail();
  const big=(n:bigint)=>{const a=[5];while(n>=128n){a.push(Number(n&127n)|128);n>>=7n}a.push(Number(n));return a};
  const roster=(e:bigint)=>bytesToHex(sha3_512(Uint8Array.from([...magic,9,4,...stringField('h3-roster:v1'),...stringField(chainId),...big(e),9,4,...keys.flatMap(k=>[8,...uvar(k.length),...k])])));
  if(nextDigest!==roster(epoch)&&nextDigest!==roster(epoch+1n))fail();
}


// Independently parse only the finite payment schemas. No generic decoder or
// prefix-only payment signing permission. The wallet verifies its own exact
// account, chain, escrow, receipt and operation fields; certified funding,
// nonce, activation and state availability remain the ledger's responsibility.
const MAX_PAYMENT=(1n<<256n)-1n, PAYMENT_WINDOW=86400000;
const startsWith=(raw:Uint8Array,prefix:number[])=>raw.length>=prefix.length&&prefix.every((v,i)=>raw[i]===v);
const sameBytes=(a:Uint8Array,b:Uint8Array)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
const escrowDigest=(chainId:string,domain:string)=>sha3_384(Uint8Array.from([...magic,9,2,...stringField(domain),...stringField(chainId)]));
const paymentEscrow=(chainId:string)=>escrowDigest(chainId,'h3-payment-escrow:v1');
const reserved=(chainId:string,value:Uint8Array)=>sameBytes(value,paymentEscrow(chainId))||sameBytes(value,escrowDigest(chainId,'h3-stake-escrow:v1'));
function paymentReader(input:Uint8Array){
  const fail=()=>{throw new TypeError('Invalid canonical H3 payment signing frame')};let at=0;
  if(input.length>16384)fail();
  const take=(n:number)=>{if(!Number.isSafeInteger(n)||n<0||at+n>input.length)fail();const b=input.subarray(at,at+n);at+=n;return b};
  const literal=(bytes:Uint8Array|number[])=>{const b=take(bytes.length);if(!bytes.every((x,i)=>x===b[i]))fail()};
  const varint=(max:bigint)=>{let n=0n;for(let i=0;i<37;i++){const b=take(1)[0];n|=BigInt(b&127)<<BigInt(7*i);if(n>max)fail();if(b<128){if(i>0&&b===0)fail();return n}}return fail()};
  const bytes=(length:number)=>{literal([8]);if(varint(BigInt(length))!==BigInt(length))fail();return take(length)};
  const variableBytes=(max:number)=>{literal([8]);const length=Number(varint(BigInt(max)));if(length===0)fail();return take(length)};
  const integer=(min:number,max=Number.MAX_SAFE_INTEGER)=>{literal([4]);const b=take(8),n=new DataView(b.buffer,b.byteOffset,b.byteLength).getFloat64(0,false);if(!Number.isSafeInteger(n)||Object.is(n,-0)||n<min||n>max)fail();return n};
  const bigint=(min=0n)=>{literal([5]);const n=varint(MAX_PAYMENT);if(n<min)fail();return n};
  const nil=()=>literal([1]);const isNull=()=>input[at]===1;
  const array=(count:number)=>{literal([9]);if(varint(BigInt(count))!==BigInt(count))fail()};
  const header=(name:string,count:number)=>{literal(magic);array(count);literal(stringField(name))};
  const deps=()=>{literal([9]);const count=Number(varint(8n)),seen=new Set<string>();for(let i=0;i<count;i++){const key=bytesToHex(bytes(64));if(seen.has(key))fail();seen.add(key)}};
  const end=()=>{if(at!==input.length)fail()};
  return {fail,take,literal,bytes,variableBytes,integer,bigint,nil,isNull,array,header,deps,end};
}
function validatePaymentState(input:Uint8Array,chainId:string,selectedAccount?:string){
  const r=paymentReader(input);r.header('h3-payment-state:v1',10);
  if(!sameBytes(r.bytes(64),hexToBytes(chainId.slice(-128)))||!sameBytes(r.bytes(48),paymentEscrow(chainId)))r.fail();
  const id=r.bytes(64),payer=r.bytes(48),payee=r.bytes(48),deposit=r.bigint(1n);r.integer(1,Number.MAX_SAFE_INTEGER-PAYMENT_WINDOW);r.bigint(1n);const paid=r.bigint();r.end();
  if(paid>deposit||sameBytes(payer,payee)||reserved(chainId,payer)||reserved(chainId,payee)||selectedAccount!==undefined&&!sameBytes(payer,decodePqAddress(selectedAccount)))r.fail();
  return {id,payer,payee};
}
function validatePaymentReceipt(input:Uint8Array,chainId:string,channelId:Uint8Array){
  const r=paymentReader(input);r.header('h3-signed-payment-state:v1',4);const content=r.variableBytes(1024),key=r.bytes(2592),signature=r.bytes(4627);r.end();
  const state=validatePaymentState(content,chainId);if(!sameBytes(channelId,state.id)||!sameBytes(state.payer,pqAccountDigest(key)))r.fail();
  const frame=Uint8Array.from([...magic,9,5,...stringField(PQ_PROFILE),...stringField('signature:payment-channel'),...stringField(chainId),...stringField(''),8,...uvar(content.length),...content]);
  if(!ml_dsa87.verify(signature,frame,key,{context:pqSignatureContext(chainId)}))r.fail();return state;
}
function validatePaymentTransaction(input:Uint8Array,chainId:string,selectedAccount?:string){
  const r=paymentReader(input);r.header('h3-payment-channel:v1',11);const kind=r.integer(0,3),from=r.bytes(48);
  if(reserved(chainId,from)||selectedAccount!==undefined&&!sameBytes(from,decodePqAddress(selectedAccount)))r.fail();
  if(kind===0){r.nil();const payee=r.bytes(48);if(sameBytes(from,payee)||reserved(chainId,payee))r.fail();r.bigint(1n);r.integer(1,Number.MAX_SAFE_INTEGER-PAYMENT_WINDOW);r.nil()}
  else{const id=r.bytes(64);r.nil();r.nil();r.nil();if(kind===3||kind===1&&r.isNull())r.nil();else{const state=validatePaymentReceipt(r.variableBytes(16384),chainId,id);if(!sameBytes(from,state.payer)&&!sameBytes(from,state.payee))r.fail()}}
  r.integer(1);r.integer(0);r.deps();r.end();
}
function validateMandateTransaction(input:Uint8Array,chainId:string,selectedAccount?:string){
  const r=paymentReader(input);r.header('h3-payment-mandate:v1',7);const kind=r.integer(0,2),from=r.bytes(48);if(reserved(chainId,from)||selectedAccount!==undefined&&!sameBytes(from,decodePqAddress(selectedAccount)))r.fail();
  if(kind===0){r.array(5);const merchant=r.bytes(48);if(sameBytes(from,merchant)||reserved(chainId,merchant))r.fail();r.bigint(1n);r.bigint(1n);const start=r.integer(0,253402300799999),expiry=r.integer(1,253402300799999),d=new Date(start),ordinal=d.getUTCFullYear()*12+d.getUTCMonth()+36,y=Math.floor(ordinal/12),m=ordinal%12,day=Math.min(d.getUTCDate(),new Date(Date.UTC(y,m+1,0)).getUTCDate()),boundary=Date.UTC(y,m,day,d.getUTCHours(),d.getUTCMinutes(),d.getUTCSeconds(),d.getUTCMilliseconds());if(start>=expiry||expiry>boundary)r.fail()}
  else if(kind===1){r.array(3);r.bytes(64);r.integer(0,35);r.bigint(1n)}else{r.array(1);r.bytes(64)}
  r.integer(1);r.integer(0);r.deps();r.end();
}
