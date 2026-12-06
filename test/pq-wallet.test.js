import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import {
  generateMnemonic,
  mnemonicToSeed,
  validateMnemonic,
} from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import {
  default as MultiWallet,
  PqWallet,
  PQ_NETWORK,
  PQ_RECOVERY_FORMAT,
  PQ_SCHEME,
} from "../exports/index.js";

const utf8 = new TextEncoder();
const chainId = `lfc:${"12".repeat(32)}`;
const otherChainId = `lfc:${"34".repeat(32)}`;

test("the default MultiWallet is PQ-only and supports chain-bound verification", async () => {
  const wallet = new MultiWallet(PQ_NETWORK, 4);
  const recoveryPhrase = await wallet.generate();
  assert.equal(recoveryPhrase.split(" ").length, 30);
  assert.throws(() => new MultiWallet("leofcoin"), /Unsupported quantum-resistant network/);

  wallet.bindChainId(chainId);
  const digest = randomBytes(32);
  const signature = await wallet.sign(digest);
  assert.equal(await wallet.verify(signature, digest), true);
  assert.equal(
    await wallet.verify(signature, new Uint8Array(32).fill(1)),
    false,
  );
  await assert.rejects(
    wallet.verify(new Uint8Array(1), digest),
    /signature length/,
  );
  wallet.destroy();
  digest.fill(0);
});

test("PQ wallet derives the same account keys and identifiers as the chain scheme", () => {
  const seed = randomBytes(64);
  const original = seed.slice();
  const accountIndex = 7;
  const wallet = PqWallet.fromSeed(seed, accountIndex);
  const derived = hkdf(
    sha512,
    seed,
    utf8.encode(`leofcoin:${PQ_SCHEME}`),
    utf8.encode(`${PQ_NETWORK}\0${accountIndex}`),
    32,
  );
  const expected = ml_dsa87.keygen(derived);

  try {
    assert.deepEqual(seed, original);
    assert.equal(wallet.accountIndex, accountIndex);
    assert.equal(
      wallet.selectedAccount,
      `lfc-pq1:${bytesToHex(expected.publicKey)}`,
    );
    assert.equal(
      wallet.id,
      `lfc-pq-id-v1-${bytesToHex(sha256(expected.publicKey))}`,
    );
    assert.throws(() => new PqWallet(-1), /uint32/);
    assert.throws(() => PqWallet.fromSeed(seed.subarray(1)), /64-byte/);
  } finally {
    wallet.destroy();
    expected.secretKey.fill(0);
    derived.fill(0);
    seed.fill(0);
    original.fill(0);
  }
});

test("PQ wallet uses LFR2 recovery and chain-bound ML-DSA signatures", async () => {
  const wallet = new PqWallet(3);
  const phrase = await wallet.generate();
  assert.equal(PQ_RECOVERY_FORMAT, "LFR2");
  assert.equal(phrase.split(" ").length, 30);
  assert.equal(validateMnemonic(phrase, wordlist), false);
  await assert.rejects(wallet.generate("unexpected"), /do not use a passphrase/);

  const recovered = new PqWallet(99);
  try {
    await recovered.recover(`  ${phrase.toUpperCase().replaceAll(" ", "   ")}  \n`);
    assert.equal(recovered.accountIndex, 3);
    assert.equal(recovered.selectedAccount, wallet.selectedAccount);
    const originalAccount = recovered.selectedAccount;

    await assert.rejects(
      recovered.recover(phrase, "unexpected"),
      /do not use a passphrase/,
    );
    const corruptedWords = phrase.split(" ");
    const replacement =
      wordlist[(wordlist.indexOf(corruptedWords[0]) + 1) % wordlist.length];
    corruptedWords[0] = replacement;
    await assert.rejects(
      recovered.recover(corruptedWords.join(" ")),
      /Invalid LFR2|Unsupported LFR2/,
    );
    await assert.rejects(
      recovered.recover(phrase.split(" ").slice(1).join(" ")),
      /Invalid wallet recovery phrase length/,
    );
    await assert.rejects(
      recovered.recover(
        "abandon ".repeat(11) + "abandon",
        "long enough passphrase",
      ),
      /Invalid BIP39 mnemonic/,
    );
    assert.equal(recovered.accountIndex, 3);
    assert.equal(recovered.selectedAccount, originalAccount);
    recovered.bindChainId(chainId);
    const digest = randomBytes(32);
    const signature = await recovered.sign(digest);
    assert.equal(
      ml_dsa87.verify(signature, digest, recovered.publicKey, {
        context: utf8.encode(`Leofcoin:${PQ_SCHEME}:${chainId}`),
      }),
      true,
    );
    assert.equal(
      ml_dsa87.verify(signature, digest, recovered.publicKey, {
        context: utf8.encode(`Leofcoin:${PQ_SCHEME}:${otherChainId}`),
      }),
      false,
    );
    digest.fill(0);
    await assert.rejects(recovered.sign(new Uint8Array(31)), /32-byte/);
    assert.throws(() => recovered.bindChainId(otherChainId), /another chain/);
  } finally {
    wallet.destroy();
    recovered.destroy();
  }
});

test("legacy BIP39 PQ wallets remain recoverable with their original passphrase", async () => {
  const accountIndex = 9;
  const passphrase = "legacy-pq-passphrase";
  const phrase = generateMnemonic(wordlist, 256);
  const seed = await mnemonicToSeed(phrase, passphrase);
  const expected = PqWallet.fromSeed(seed, accountIndex);
  const recovered = new PqWallet(accountIndex);
  try {
    await recovered.recover(phrase, passphrase);
    assert.equal(recovered.selectedAccount, expected.selectedAccount);
  } finally {
    seed.fill(0);
    expected.destroy();
    recovered.destroy();
  }
});

test("encrypted PQ backups round-trip account indices and locking clears signing access", async () => {
  const wallet = new PqWallet(11);
  await wallet.generate();
  const account = wallet.selectedAccount;
  await assert.rejects(wallet.export("short"), /at least 12/);
  await assert.rejects(wallet.export(undefined), /at least 12/);
  await assert.rejects(wallet.lock("short"), /at least 12/);
  assert.equal(wallet.locked, false);
  const backup = await wallet.export("correct horse battery staple");
  const restored = new PqWallet();
  try {
    await restored.import("correct horse battery staple", backup);
    assert.equal(restored.accountIndex, 11);
    assert.equal(restored.selectedAccount, account);
    await assert.rejects(
      restored.import("incorrect but sufficiently long", backup),
    );
    await assert.rejects(restored.import("short", backup), /at least 12/);
    assert.equal(restored.selectedAccount, account);
    restored.bindChainId(chainId);
    await restored.lock("correct horse battery staple");
    assert.equal(restored.selectedAccount, account);
    await assert.rejects(restored.sign(new Uint8Array(32)), /live private key/);
    await assert.rejects(restored.unlock("short"), /at least 12/);
    await assert.rejects(restored.unlock("incorrect but sufficiently long"));
    assert.equal(restored.locked, true);
    await assert.rejects(restored.sign(new Uint8Array(32)), /live private key/);
    await restored.load("correct horse battery staple");
    assert.equal(restored.locked, false);
    assert.equal(restored.selectedAccount, account);
    assert.equal((await restored.generate()).split(" ").length, 30);
    await assert.rejects(
      restored.generate("unexpected"),
      /do not use a passphrase/,
    );
    await assert.rejects(restored.load(undefined, true), /explicitly generated/);
  } finally {
    wallet.destroy();
    restored.destroy();
  }
});

test("PQ wallet profiles bind an encrypted backup to its public identity", async () => {
  const password = "profile backup password";
  const source = new PqWallet(8);
  const other = new PqWallet(2);
  const restored = new PqWallet();
  const unchangedSeed = randomBytes(64);
  const unchanged = PqWallet.fromSeed(unchangedSeed, 2);
  unchangedSeed.fill(0);
  try {
    await source.generate();
    await other.generate();
    const profile = await source.exportProfile(password);
    assert.deepEqual(
      Object.keys(profile).sort(),
      [
        "accountIndex",
        "address",
        "encryptedBackup",
        "format",
        "network",
        "scheme",
        "version",
        "walletId",
      ],
    );
    assert.equal(profile.walletId, source.id);
    assert.equal(profile.address, source.selectedAccount);
    assert.equal(profile.accountIndex, 8);
    assert.equal(JSON.stringify(profile).includes(password), false);

    await restored.importProfile(password, JSON.stringify(profile));
    assert.equal(restored.id, source.id);
    assert.equal(restored.selectedAccount, source.selectedAccount);
    assert.equal(restored.accountIndex, source.accountIndex);

    const originalIdentity = unchanged.id;
    const originalAddress = unchanged.selectedAccount;
    await assert.rejects(
      unchanged.importProfile("wrong profile backup password", profile),
    );
    assert.equal(unchanged.id, originalIdentity);
    assert.equal(unchanged.selectedAccount, originalAddress);

    const otherProfile = await other.exportProfile(password);
    await assert.rejects(
      unchanged.importProfile(password, {
        ...profile,
        accountIndex: otherProfile.accountIndex,
        walletId: otherProfile.walletId,
        address: otherProfile.address,
      }),
      /does not match its profile/,
    );
    assert.equal(unchanged.id, originalIdentity);
    assert.equal(unchanged.selectedAccount, originalAddress);
  } finally {
    source.destroy();
    other.destroy();
    restored.destroy();
    unchanged.destroy();
  }
});


