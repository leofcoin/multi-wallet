import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha512 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { assertPasswordLength } from "./password.js";
import { encodePqH3Recovery, decodePqH3Recovery, PQ_H3_RECOVERY_FORMAT } from "./pq-recovery.js";
import { encryptBackup, decryptBackup, PQ_SIGNATURE_BYTES } from "./pq-wallet.js";
import { pqH3Address, assertPqH3Address } from "./pq-h3-address.js";
import { PQ_H3_NETWORK, PQ_H3_SCHEME, assertPqH3ChainId, pqH3SignatureContext, snapshotPqH3SigningFrame, type PqH3Purpose } from "./pq-h3-signing.js";

export { PQ_H3_PROFILE, PQ_H3_NETWORK, PQ_H3_SCHEME, assertPqH3ChainId, pqH3SignatureContext, type PqH3Purpose } from "./pq-h3-signing.js";
export { PQ_H3_RECOVERY_FORMAT } from "./pq-recovery.js";

export const PQ_H3_WALLET_PROFILE_FORMAT = "leofcoin:pq-h3-research-wallet-profile";
const BACKUP_FORMAT = "leofcoin:pq-h3-research-wallet";
const VERSION = 1;
const utf8 = new TextEncoder();
const MAGIC = utf8.encode("LFH3");
const KEY_DOMAIN = utf8.encode("leofcoin:ML-DSA-87:h3-research:key:v1");
const RECOVERY_DOMAIN = utf8.encode("leofcoin:pq-h3-recovery:LFR4:v1");
const MAX_BACKUP = 8192;
const MAX_PROFILE = 20000;

export type PqH3WalletProfile = {
  format: typeof PQ_H3_WALLET_PROFILE_FORMAT;
  version: 1;
  network: typeof PQ_H3_NETWORK;
  scheme: typeof PQ_H3_SCHEME;
  chainId: string;
  accountIndex: number;
  address: string;
  encryptedBackup: string;
};
function accountIndex(value: unknown): asserts value is number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > 0xffffffff)
    throw new RangeError("Account index must be uint32");
}
function password(value: unknown): asserts value is string {
  if (typeof value !== "string" || value.length > 1024) throw new TypeError("Invalid bounded H3 backup password");
  assertPasswordLength(value, "Backup password");
}
function record(input: unknown, keys: string): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).sort().join(",") !== keys || Object.getOwnPropertySymbols(input).length)
    throw new TypeError("Invalid H3 wallet record");
  const result: Record<string, unknown> = {};
  for (const key of keys.split(",")) {
    const field = Object.getOwnPropertyDescriptor(input, key);
    if (!field || !("value" in field)) throw new TypeError("Invalid H3 wallet record");
    result[key] = field.value;
  }
  return result;
}
function parseProfile(value: unknown, expected: string): PqH3WalletProfile {
  if (typeof value === "string") {
    if (value.length > MAX_PROFILE) throw new TypeError("Invalid H3 wallet profile");
    value = JSON.parse(value);
  }
  const p = record(value,"accountIndex,address,chainId,encryptedBackup,format,network,scheme,version");
  accountIndex(p.accountIndex);
  if (p.format !== PQ_H3_WALLET_PROFILE_FORMAT || p.version !== VERSION ||
      p.network !== PQ_H3_NETWORK || p.scheme !== PQ_H3_SCHEME || p.chainId !== expected ||
      typeof p.encryptedBackup !== "string" || !p.encryptedBackup.length || p.encryptedBackup.length > MAX_BACKUP)
    throw new TypeError("Invalid H3 wallet profile or chain");
  assertPqH3Address(p.address);
  return p as PqH3WalletProfile;
}

/**
 * Explicit offline research wallet, separate from ordinary v8. The address
 * is a compact checksum-encoded SHA3-384 digest; full public key is separate.
 * Distinct keys, recovery, stored profile, chain and signing scope.
 * No 32-byte digest API and no default-wallet/runtime integration.
 */
export class PqH3Wallet {
  #index: number;
  #seed?: Uint8Array;
  #secret?: Uint8Array;
  #public?: Uint8Array;
  #chain?: string;
  #encrypted?: string;
  #locked = false;
  #destroyed = false;
  #revision = 0;

  constructor(index = 0) { accountIndex(index); this.#index = index; }
  static fromSeed(seed: Uint8Array, index = 0): PqH3Wallet {
    const wallet = new PqH3Wallet(index);
    wallet.#install(seed,index);
    return wallet;
  }
  get network() { return PQ_H3_NETWORK; }
  get scheme() { return PQ_H3_SCHEME; }
  get recoveryFormat() { return PQ_H3_RECOVERY_FORMAT; }
  get accountIndex() { return this.#index; }
  get chainId() { return this.#chain; }
  get locked() { return this.#locked || this.#destroyed; }
  get publicKey() {
    if (!this.#public) throw new Error("H3 wallet is not initialized");
    return this.#public.slice();
  }
  get selectedAccount() { return pqH3Address(this.publicKey); }
  get id() { return this.selectedAccount; }

  #fresh() {
    if (this.#destroyed || this.#locked || this.#public || this.#chain)
      throw new Error("H3 wallet must be fresh");
  }
  #live() {
    if (this.#destroyed || this.#locked || !this.#seed || !this.#secret)
      throw new Error("H3 wallet has no live private key");
  }
  #bound() {
    if (this.#destroyed || !this.#public || !this.#chain) throw new Error("H3 wallet requires validated chain binding");
    return this.#chain;
  }
  #check(revision: number) {
    if (this.#revision !== revision || this.#destroyed) throw new Error("H3 wallet changed during operation");
  }
  #install(seed: Uint8Array, index: number) {
    this.#fresh(); accountIndex(index);
    if (!(seed instanceof Uint8Array) || seed.length !== 64) throw new TypeError("H3 requires a 64-byte wallet seed");
    const copy = Uint8Array.from(seed);
    let derived: Uint8Array | undefined;
    try {
      derived = hkdf(sha512, copy, KEY_DOMAIN, utf8.encode(PQ_H3_NETWORK + "\0" + index), 32);
      const keys = ml_dsa87.keygen(derived);
      this.#seed = copy; this.#secret = keys.secretKey; this.#public = keys.publicKey;
      this.#index = index; this.#revision++;
    } catch (error) { copy.fill(0); throw error; }
    finally { derived?.fill(0); }
  }
  async generate(): Promise<string> {
    this.#fresh();
    if (arguments.length) throw new TypeError("LFR4 recovery does not use a passphrase");
    const entropy = crypto.getRandomValues(new Uint8Array(32));
    let seed: Uint8Array | undefined;
    try {
      const phrase = encodePqH3Recovery(entropy, this.#index);
      seed = hkdf(sha512, entropy, RECOVERY_DOMAIN, utf8.encode(PQ_H3_NETWORK), 64);
      this.#install(seed,this.#index); return phrase;
    } finally { entropy.fill(0); seed?.fill(0); }
  }
  async recover(phrase: string): Promise<void> {
    this.#fresh();
    if (arguments.length !== 1) throw new TypeError("LFR4 recovery does not use a passphrase");
    const data = decodePqH3Recovery(phrase);
    let seed: Uint8Array | undefined;
    try {
      seed = hkdf(sha512, data.entropy, RECOVERY_DOMAIN, utf8.encode(PQ_H3_NETWORK), 64);
      this.#install(seed,data.accountIndex);
    } finally { data.entropy.fill(0); seed?.fill(0); }
  }
  bindChainId(chainId: string) {
    assertPqH3ChainId(chainId); this.#live();
    if (this.#chain && this.#chain !== chainId) throw new Error("H3 wallet is already bound to another chain");
    if (!this.#chain) { this.#chain = chainId; this.#revision++; }
  }
  signPreimage(purpose: PqH3Purpose, preimage: Uint8Array, validatorContract?: string): Uint8Array {
    this.#live();
    const chain = this.#bound();
    const snap = snapshotPqH3SigningFrame(purpose, chain, preimage, validatorContract);
    return ml_dsa87.sign(snap, this.#secret!, { context: pqH3SignatureContext(chain) });
  }
  /** Domain-separated proof of wallet ownership of one authenticated peer
   * identity to one verifier, for a fresh verifier-generated challenge. */
  authorizeValidatorPeer(localPeer: string, remotePeer: string, challenge: Uint8Array): Uint8Array {
    this.#live();
    const chain = this.#bound();
    const valid=(value:string)=>typeof value==="string"&&/^pq-peer1:[0-9a-f]{128}$/.test(value);
    if(!valid(localPeer)||!valid(remotePeer)||localPeer===remotePeer||!(challenge instanceof Uint8Array)||challenge.length!==64)
      throw new TypeError("Invalid H3 validator peer challenge");
    const frame=new Uint8Array(4+64*4);
    frame.set(utf8.encode("LVP1"));frame.set(hexToBytes(chain.slice(-128)),4);
    frame.set(hexToBytes(localPeer.slice(-128)),68);frame.set(hexToBytes(remotePeer.slice(-128)),132);
    frame.set(challenge,196);
    return ml_dsa87.sign(frame,this.#secret!,{context:utf8.encode("Leofcoin:H3:validator-peer:v1")});
  }
  /** Preserve the released RC1 bounded, typed chat-device authorization. */
  authorizeChatDevice(signingKey: Uint8Array, encryptionKey: Uint8Array, issuedAt: number, expiresAt: number): Uint8Array {
    this.#live();
    const chain = this.#bound();
    if (!(signingKey instanceof Uint8Array) || signingKey.length !== 2592 ||
        !(encryptionKey instanceof Uint8Array) || encryptionKey.length !== 1568 ||
        !Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(expiresAt) ||
        issuedAt < 1 || expiresAt <= issuedAt || expiresAt - issuedAt > 86400000 ||
        Math.abs(Date.now() - issuedAt) > 60000 || expiresAt <= Date.now())
      throw new TypeError("Invalid H3 chat device authorization");
    const frame = new Uint8Array(4 + 64 + 16 + 2592 + 1568);
    frame.set(utf8.encode("LHC1"));
    frame.set(hexToBytes(chain.slice(-128)), 4);
    const dates = new DataView(frame.buffer);
    dates.setBigUint64(68, BigInt(issuedAt));
    dates.setBigUint64(76, BigInt(expiresAt));
    frame.set(signingKey, 84);
    frame.set(encryptionKey, 2676);
    return ml_dsa87.sign(frame, this.#secret!, { context: utf8.encode("Leofcoin:H3:chat-device:v1") });
  }
  verifyPreimage(purpose: PqH3Purpose, signature: Uint8Array, preimage: Uint8Array, validatorContract?: string): boolean {
    const chain = this.#bound();
    if (!(signature instanceof Uint8Array) || signature.length !== PQ_SIGNATURE_BYTES) throw new TypeError("Invalid ML-DSA-87 signature length");
    const snap = snapshotPqH3SigningFrame(purpose, chain, preimage, validatorContract);
    return ml_dsa87.verify(Uint8Array.from(signature), snap, this.#public!, { context: pqH3SignatureContext(chain) });
  }
  async export(passwordValue: string): Promise<string> {
    password(passwordValue); this.#live();
    const chain = this.#bound(), revision = this.#revision;
    const encrypted = await encryptBackup(passwordValue, JSON.stringify({
      format: BACKUP_FORMAT, version: VERSION, network: PQ_H3_NETWORK, scheme: PQ_H3_SCHEME,
      chainId: chain, accountIndex: this.#index, seed: bytesToHex(this.#seed!)
    }), MAGIC);
    this.#check(revision);
    return encrypted;
  }
  async exportProfile(passwordValue: string): Promise<PqH3WalletProfile> {
    const chainId = this.#bound(), accountIndex = this.#index, address = this.selectedAccount;
    const encryptedBackup = await this.export(passwordValue);
    return { format: PQ_H3_WALLET_PROFILE_FORMAT, version: VERSION, network: PQ_H3_NETWORK,
      scheme: PQ_H3_SCHEME, chainId, accountIndex, address, encryptedBackup };
  }
  async #candidate(passwordValue: string, encrypted: string, expected: string): Promise<PqH3Wallet> {
    password(passwordValue); assertPqH3ChainId(expected);
    const decoded = record(JSON.parse(await decryptBackup(passwordValue,encrypted,MAGIC,true)),
      "accountIndex,chainId,format,network,scheme,seed,version");
    accountIndex(decoded.accountIndex);
    if (decoded.format !== BACKUP_FORMAT || decoded.version !== VERSION || decoded.network !== PQ_H3_NETWORK ||
        decoded.scheme !== PQ_H3_SCHEME || decoded.chainId !== expected ||
        typeof decoded.seed !== "string" || !/^[0-9a-f]{128}$/.test(decoded.seed) || decoded.seed.length !== 128)
      throw new TypeError("Invalid H3 encrypted backup or chain");
    const seed = hexToBytes(decoded.seed);
    const candidate = new PqH3Wallet(decoded.accountIndex);
    try {
      candidate.#install(seed,decoded.accountIndex); candidate.bindChainId(expected);
      return candidate;
    } catch(error) { candidate.destroy(); throw error; }
    finally { seed.fill(0); }
  }
  #adopt(candidate: PqH3Wallet) {
    this.#clearSecret();
    this.#seed = candidate.#seed; candidate.#seed = undefined;
    this.#secret = candidate.#secret; candidate.#secret = undefined;
    this.#public = candidate.#public; candidate.#public = undefined;
    this.#chain = candidate.#chain; this.#index = candidate.#index;
    this.#encrypted = undefined; this.#locked = false; this.#revision++;
  }
  async import(passwordValue: string, encrypted: string, expectedChainId: string): Promise<void> {
    this.#fresh(); const revision = this.#revision;
    const candidate = await this.#candidate(passwordValue,encrypted,expectedChainId);
    try { this.#check(revision); this.#fresh(); this.#adopt(candidate); }
    finally { candidate.destroy(); }
  }
  async importProfile(passwordValue: string, value: unknown, expectedChainId: string): Promise<void> {
    this.#fresh(); assertPqH3ChainId(expectedChainId);
    const revision = this.#revision, p = parseProfile(value,expectedChainId);
    const candidate = await this.#candidate(passwordValue,p.encryptedBackup,expectedChainId);
    try {
      if (candidate.accountIndex !== p.accountIndex || candidate.selectedAccount !== p.address)
        throw new TypeError("H3 encrypted backup does not match profile identity");
      this.#check(revision); this.#fresh(); this.#adopt(candidate);
    } finally { candidate.destroy(); }
  }
  async lock(passwordValue: string): Promise<void> {
    password(passwordValue);
    if (this.#destroyed) throw new Error("H3 wallet destroyed");
    if (this.#locked) return;
    const revision = this.#revision, encrypted = await this.export(passwordValue);
    this.#check(revision);
    this.#encrypted = encrypted; this.#clearSecret(); this.#locked = true; this.#revision++;
  }
  async unlock(passwordValue: string): Promise<void> {
    if (this.#destroyed || !this.#locked || !this.#encrypted) throw new Error("H3 wallet is not locked");
    const revision = this.#revision, chain = this.#bound(), address = this.selectedAccount, index = this.#index;
    const candidate = await this.#candidate(passwordValue,this.#encrypted,chain);
    try {
      if (candidate.selectedAccount !== address || candidate.accountIndex !== index) throw new Error("H3 unlock identity mismatch");
      this.#check(revision); this.#adopt(candidate);
    } finally { candidate.destroy(); }
  }
  #clearSecret() { this.#seed?.fill(0); this.#secret?.fill(0); this.#seed=undefined; this.#secret=undefined; }
  destroy() {
    this.#revision++; this.#clearSecret(); this.#public=undefined; this.#chain=undefined;
    this.#encrypted=undefined; this.#destroyed=true; this.#locked=true;
  }
}
