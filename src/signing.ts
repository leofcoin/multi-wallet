import {sha3_512} from '@noble/hashes/sha3.js';
import {bytesToHex} from '@noble/hashes/utils.js';
import {pqAddress} from './address.js';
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
  checkpoint: ["h3-post-state-checkpoint:v1", 13]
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
  preimage: Uint8Array, validatorContract?: string): Uint8Array {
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
