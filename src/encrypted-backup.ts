/** Internal, canonical LFH3 encrypted backup envelope.
 * Identical KDF, authenticated header, encoding and strict decoding to v9 H3.
 * No legacy envelope or caller-selected algorithm is supported. */
import { scryptAsync } from "@noble/hashes/scrypt.js";
import base58check from "@vandeurenglenn/base58check";

const utf8 = new TextEncoder();
const MAGIC = utf8.encode("LFH3");
const BACKUP_ENVELOPE_VERSION = 2;
const BACKUP_SALT_LENGTH = 16;
const BACKUP_IV_LENGTH = 12;
const BACKUP_HEADER_LENGTH = MAGIC.length + 1;
const BACKUP_CIPHERTEXT_MIN_LENGTH = 16;
const BACKUP_MAX_ENCODED_LENGTH = 8192;
const backupKdfOptions = {
  N: 2 ** 15,
  r: 8,
  p: 1,
  dkLen: 32,
  maxmem: 64 * 1024 * 1024,
};

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

async function importAesKey(
  keyBytes: Uint8Array,
  usage: KeyUsage[],
): Promise<CryptoKey> {
  const rawKey = toArrayBuffer(keyBytes);
  try {
    return await globalThis.crypto.subtle.importKey(
      "raw",
      rawKey,
      { name: "AES-GCM" },
      false,
      usage,
    );
  } finally {
    new Uint8Array(rawKey).fill(0);
  }
}

export async function encryptBackup(password: string, payload: string): Promise<string> {
  const passwordBytes = utf8.encode(password);
  let payloadBytes: Uint8Array | undefined;
  let keyBytes: Uint8Array | undefined;
  try {
    const salt = new Uint8Array(BACKUP_SALT_LENGTH);
    const iv = new Uint8Array(BACKUP_IV_LENGTH);
    globalThis.crypto.getRandomValues(salt);
    globalThis.crypto.getRandomValues(iv);
    const header = new Uint8Array(BACKUP_HEADER_LENGTH);
    header.set(MAGIC);
    header[MAGIC.length] = BACKUP_ENVELOPE_VERSION;
    payloadBytes = utf8.encode(payload);
    keyBytes = await scryptAsync(passwordBytes, salt, backupKdfOptions);
    const key = await importAesKey(keyBytes, ["encrypt"]);
    const plaintext = toArrayBuffer(payloadBytes);
    let encrypted: ArrayBuffer;
    try {
      encrypted = await globalThis.crypto.subtle.encrypt(
        {
          name: "AES-GCM",
          iv: toArrayBuffer(iv),
          additionalData: toArrayBuffer(header),
        },
        key,
        plaintext,
      );
    } finally {
      new Uint8Array(plaintext).fill(0);
    }
    const ciphertext = new Uint8Array(
      encrypted,
    );
    const envelope = new Uint8Array(
      header.length + salt.length + iv.length + ciphertext.length,
    );
    envelope.set(header);
    envelope.set(salt, header.length);
    envelope.set(iv, header.length + salt.length);
    envelope.set(ciphertext, header.length + salt.length + iv.length);
    ciphertext.fill(0);
    return base58check.encode(envelope);
  } finally {
    passwordBytes.fill(0);
    payloadBytes?.fill(0);
    keyBytes?.fill(0);
  }
}

export async function decryptBackup(password: string, encoded: string): Promise<string> {
  if (typeof encoded !== "string" || encoded.length === 0 || encoded.length > BACKUP_MAX_ENCODED_LENGTH)
    throw new TypeError("Invalid PQ wallet backup envelope");
  const { data, prefix } = await base58check.decode(encoded);
  if (prefix.length !== 2 || prefix[0] !== 48 || prefix[1] !== 48 ||
      await base58check.encode(data) !== encoded)
    throw new TypeError("Noncanonical PQ wallet backup envelope");
  const minimumLength =
    BACKUP_HEADER_LENGTH +
    BACKUP_SALT_LENGTH +
    BACKUP_IV_LENGTH +
    BACKUP_CIPHERTEXT_MIN_LENGTH;
  if (
    data.length < minimumLength ||
    !MAGIC.every((byte, index) => data[index] === byte) ||
    data[MAGIC.length] !== BACKUP_ENVELOPE_VERSION
  )
    throw new TypeError("Invalid PQ wallet backup envelope");

  const saltStart = BACKUP_HEADER_LENGTH;
  const ivStart = saltStart + BACKUP_SALT_LENGTH;
  const ciphertextStart = ivStart + BACKUP_IV_LENGTH;
  const header = data.slice(0, BACKUP_HEADER_LENGTH);
  const salt = data.slice(saltStart, ivStart);
  const iv = data.slice(ivStart, ciphertextStart);
  const ciphertext = data.slice(ciphertextStart);
  const passwordBytes = utf8.encode(password);
  let keyBytes: Uint8Array | undefined;
  let plaintext: Uint8Array | undefined;
  try {
    keyBytes = await scryptAsync(passwordBytes, salt, backupKdfOptions);
    const key = await importAesKey(keyBytes, ["decrypt"]);
    plaintext = new Uint8Array(
      await globalThis.crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: toArrayBuffer(iv),
          additionalData: toArrayBuffer(header),
        },
        key,
        toArrayBuffer(ciphertext),
      ),
    );
    return new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
  } finally {
    passwordBytes.fill(0);
    keyBytes?.fill(0);
    plaintext?.fill(0);
  }
}
