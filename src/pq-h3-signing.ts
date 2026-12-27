/** Exact research-only full-preimage frame. Not a general application decoder. */
export const PQ_H3_PROFILE = "leofcoin:research:pq-h3:sha3-512:account-sha3-384:ml-dsa87-pure:v1";
export const PQ_H3_NETWORK = "leofcoin:pq-research-h3";
export const PQ_H3_SCHEME = "ML-DSA-87:pure:h3-research:v1";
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
  "round-proposal": ["h3-round-proposal:v1", 7]
} as const);
export type PqH3Purpose = keyof typeof messageCodes;

function assertId(value: unknown, kind: "chain" | "contract"): asserts value is string {
  const prefix = "lfc-pq-research-h3:" + kind + ":";
  if (typeof value !== "string" || value.length !== prefix.length + 128 ||
      !value.startsWith(prefix) || !/^[0-9a-f]{128}$/.test(value.slice(prefix.length)))
    throw new TypeError("Invalid H3 research " + kind + " ID");
}
export function assertPqH3ChainId(value: unknown): asserts value is string { assertId(value, "chain"); }
export function pqH3SignatureContext(chainId: string): Uint8Array {
  assertPqH3ChainId(chainId);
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
export function snapshotPqH3SigningFrame(purpose: PqH3Purpose, chainId: string,
  preimage: Uint8Array, validatorContract?: string): Uint8Array {
  assertPqH3ChainId(chainId);
  if (typeof purpose !== "string" || !Object.hasOwn(messageCodes, purpose))
    throw new TypeError("Invalid H3 signature purpose");
  const isVote = purpose === "proposal" || purpose === "prevote" || purpose === "precommit" || purpose === "round-proposal";
  if (isVote) assertId(validatorContract, "contract");
  else if (validatorContract !== undefined) throw new TypeError("Unexpected H3 validator scope");
  if (!(preimage instanceof Uint8Array) || preimage.length > MAX_CONTENT + 1024 || preimage.length === 0)
    throw new TypeError("Invalid bounded H3 preimage");
  const snap = Uint8Array.from(preimage);
  const prefix = [...magic, 9, 5, ...stringField(PQ_H3_PROFILE), ...stringField("signature:" + purpose),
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
  const shape=messageCodes[purpose];
  const messagePrefix = [...magic, 9, shape[1], ...stringField(shape[0])];
  // LFC1 number fields have tag 4 followed by big-endian float64.
  if(shape.length===3){const n=new Uint8Array(8);new DataView(n.buffer).setFloat64(0,shape[2],false);messagePrefix.push(4,...n); }
  if (length <= messagePrefix.length || !messagePrefix.every((byte, index) => snap[offset + index] === byte))
    throw new TypeError("Wrong H3 inner message codec or version");
  return snap;
}
