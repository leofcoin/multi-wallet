/** Exact research-only full-preimage frame. Not a general application decoder. */
export const PQ_H2_PROFILE = "leofcoin:research:pq-hash-profile:sha3-512:ml-dsa87-pure:v1";
export const PQ_H2_NETWORK = "leofcoin:pq-research-h2";
export const PQ_H2_SCHEME = "ML-DSA-87:pure:h2-research:v1";
const utf8 = new TextEncoder();
const magic = Uint8Array.of(0x4c, 0x46, 0x43, 1);
const MAX_CONTENT = 1024 * 1024;
// Frozen codec identities of the previous isolated research graph, not new
// production messages. Verified against actual project serializer in integration.
const messageCodes = Object.freeze({
  transaction: 0x746d,
  producer: 0x626d,
  proposal: 0x70726d,
  prevote: 0x70766d,
  precommit: 0x7063636d,
  "round-proposal": null, // distinct bounded canonical LFC1 envelope
});
export type PqH2Purpose = keyof typeof messageCodes;

function assertId(value: unknown, kind: "chain" | "contract"): asserts value is string {
  const prefix = "lfc-pq-research-h2:" + kind + ":";
  if (typeof value !== "string" || value.length !== prefix.length + 128 ||
      !value.startsWith(prefix) || !/^[0-9a-f]{128}$/.test(value.slice(prefix.length)))
    throw new TypeError("Invalid H2 research " + kind + " ID");
}
export function assertPqH2ChainId(value: unknown): asserts value is string { assertId(value, "chain"); }
export function pqH2SignatureContext(chainId: string): Uint8Array {
  assertPqH2ChainId(chainId);
  const bytes = utf8.encode("Leofcoin:research:h2:ML-DSA-87:pure:v1:" + chainId);
  if (bytes.length > 255) throw new TypeError("Invalid H2 context length");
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
export function snapshotPqH2SigningFrame(purpose: PqH2Purpose, chainId: string,
  preimage: Uint8Array, validatorContract?: string): Uint8Array {
  assertPqH2ChainId(chainId);
  if (typeof purpose !== "string" || !Object.hasOwn(messageCodes, purpose))
    throw new TypeError("Invalid H2 signature purpose");
  const isVote = purpose === "proposal" || purpose === "prevote" || purpose === "precommit" || purpose === "round-proposal";
  if (isVote) assertId(validatorContract, "contract");
  else if (validatorContract !== undefined) throw new TypeError("Unexpected H2 validator scope");
  if (!(preimage instanceof Uint8Array) || preimage.length > MAX_CONTENT + 1024 || preimage.length === 0)
    throw new TypeError("Invalid bounded H2 preimage");
  const snap = Uint8Array.from(preimage);
  const prefix = [...magic, 9, 5, ...stringField(PQ_H2_PROFILE), ...stringField("signature:" + purpose),
    ...stringField(chainId), ...stringField(isVote ? validatorContract! : ""), 8];
  if (snap.length <= prefix.length || !prefix.every((byte, index) => snap[index] === byte))
    throw new TypeError("Noncanonical or mismatching H2 signing frame");
  let offset = prefix.length, length = 0, finished = false;
  for (let index = 0; index < 3; index++) {
    if (offset >= snap.length) throw new TypeError("Truncated H2 signing frame");
    const b = snap[offset++];
    length += (b & 127) * 128 ** index;
    if (b < 128) {
      if (index > 0 && b === 0) throw new TypeError("Noncanonical H2 content length");
      finished = true; break;
    }
  }
  if (!finished || length < 1 || length > MAX_CONTENT || snap.length - offset !== length)
    throw new TypeError("Invalid H2 content length");
  // The new justified proposal binds its exact valid-round proof and
  // coordinates in a distinct LFC1 envelope. Only the fixed inner scope
  // prefix is recognized here; application consensus verifies the proof.
  const messagePrefix = purpose === "round-proposal"
    ? [...magic, 9, 11, ...stringField(PQ_H2_PROFILE), ...stringField("round-proposal:v1"),
      ...stringField(chainId), ...stringField(validatorContract!)]
    : [...uvar(messageCodes[purpose]!), ...magic];
  if (length <= messagePrefix.length || !messagePrefix.every((byte, index) => snap[offset + index] === byte))
    throw new TypeError("Wrong H2 inner message codec or version");
  return snap;
}
