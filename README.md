# multi-wallet

[![Build Status](https://img.shields.io/travis/VandeurenGlenn/multi-wallet/master.svg?style=for-the-badge)](https://travis-ci.org/vandeurenglenn/multi-wallet)
[![npm](https://img.shields.io/npm/dt/multi-wallet.svg?style=for-the-badge)](https://www.npmjs.com/package/multi-wallet)
[![David](https://img.shields.io/david/vandeurenglenn/multi-wallet.svg?style=for-the-badge)](https://github.com/vandeurenglenn/multi-wallet)
[![npm](https://img.shields.io/npm/v/multi-wallet.svg?style=for-the-badge)](https://www.npmjs.com/package/multi-wallet)

> Post-quantum wallet for Leofcoin

## install
### npm
```sh
npm i multi-wallet --save
```
### yarn
```sh
yarn add multi-wallet
```

## Usage

The default `MultiWallet` uses ML-DSA-87 on the `leofcoin:pq` network. It
rejects classical network names rather than silently creating a classical
wallet.

```js
import MultiWallet, { generateSecurePassword } from '@leofcoin/multi-wallet';

const wallet = new MultiWallet('leofcoin:pq', 0);
const recoveryPhrase = await wallet.generate();
wallet.bindChainId(chainId);
const address = wallet.paymentAddress; // share this checksummed address
const signature = await wallet.sign(transactionDigest);
const valid = await wallet.verify(signature, transactionDigest);
const backupPassword = generateSecurePassword();
const backup = await wallet.export(backupPassword);
```

The `leofcoin:pq` network must validate ML-DSA-87 signatures. Classical
network names such as `leofcoin`, `bitcoin`, and `ethereum` are rejected by
the default wallet. Save `backupPassword` in a password manager or another
secure place; do not generate it inline and discard it, or the encrypted
backup cannot be opened later.

`generateSecurePassword()` creates a 64-character password using
`crypto.getRandomValues` (384 bits of entropy). It accepts a custom length from
12 to 1024 characters and throws if secure randomness is unavailable; it never
falls back to `Math.random()`. Store the generated password securely; it is
intentionally too long to memorize.

Version 8 removes classical wallets, BIP32, WIF, MultiWIF, and BIP39 recovery.
Existing classical wallets and older BIP39 PQ recovery phrases cannot be
restored using this version. Moving funds to a PQ address requires the destination
chain to accept ML-DSA-87 transactions.

## Post-quantum recovery and keys

The default `MultiWallet` and the lower-level `PqWallet` use ML-DSA-87 (FIPS
204) on the experimental `leofcoin:pq` network, with the versioned `LFR2` recovery
format. `LFR2` encodes 256 bits of cryptographically random entropy, a format
version, the account index, and a 32-bit checksum as 30 words. It uses the
English BIP39 word list, but it is **not a BIP39 mnemonic** and must only be
recovered with this wallet. The entropy is domain-separated with HKDF-SHA512
before ML-DSA key generation.

The recovery phrase is a bearer secret: anyone who obtains it can recover the
wallet. Never choose words yourself or store the phrase in an online account.
The checksum helps detect accidental transcription errors; it does not protect
the phrase from an attacker or correct errors automatically. No software
wallet can honestly be guaranteed “unhackable.”
The LFR2 phrase itself is the complete recovery credential; there is no
additional passphrase or recovery bypass. An encrypted backup instead requires
its password, and failed password attempts leave the wallet locked.

```js
import {
  PqWallet,
  generateSecurePassword,
} from '@leofcoin/multi-wallet';

const wallet = new PqWallet(0);
const walletPassword = generateSecurePassword();
const recoveryPhrase = await wallet.generate();
// Or recover with: await wallet.recover(recoveryPhrase)
wallet.bindChainId(chainId); // required before signing on a validated PQ chain
const signature = await wallet.sign(transactionDigest); // exactly 32 bytes
const encryptedBackup = await wallet.export(walletPassword);
```

`recover()` accepts only LFR2 phrases, which encode their account index and do
not use a separate passphrase. An encrypted seed backup can also restore the
wallet with its separate backup password.

Share `wallet.paymentAddress`, not `wallet.selectedAccount`. The payment address
uses the `LFC-PQ1:` prefix, a versioned SHA-256 checksum and uppercase Base32.
`decodePqPaymentAddress()` validates it and returns the ML-DSA public key. The
chain's internal `lfc-pq1:` account remains unchanged. A checksum detects
accidental corruption; it does not authenticate the recipient or identify
which PQ genesis to use. The resulting QR code is dense and may not scan on
every device.

`deriveBeaconStorageKey()` requires an unlocked wallet bound to a validated
chain ID. It returns a disposable 32-byte secret scoped to that chain and
account; callers must erase it after use and must never publish it. The key
protects local experimental beacon records, not transactions or transport.

The encoding after the prefix is the `@vandeurenglenn/base32` base-x encoding
with alphabet `ABCDEFGHIJKLMNOPQRSTUVWXYZ234567` (not RFC 4648). Its bytes are
the 2592-byte public key followed by SHA-256 of UTF-8
`leofcoin:pq-payment-address:v1`, a zero byte, and the public key. Decoders
require this exact canonical encoding.

The password passed to `export()`, `import()`, `lock()`, or `unlock()` protects
the encrypted backup using scrypt (N=2^15, r=8, p=1) and AES-256-GCM. Use a
unique, high-entropy password; a password meeting only the 12-character
minimum can still be guessable.
Pending import, unlock, and lock operations fail if the wallet changes or is
destroyed before they finish; retry using the current wallet state.

## Host passkey unlock

`PqWallet` stays independent of browser credentials. A host can use a
WebAuthn-PRF passkey to encrypt its local copy of the wallet password, then use
that password to import the encrypted PQ profile:

```js
const profile = await wallet.exportProfile(backupPassword);
await walletStore.put('identity', JSON.stringify(profile));

// After the host's passkey flow returns the locally unwrapped password:
const restored = new PqWallet(profile.accountIndex);
await restored.importProfile(passkeyResult.password, profile);
restored.bindChainId(chainId);
```

The profile contains a stable public `walletId`, address, account index, and
the encrypted backup; it does not contain the plaintext password or recovery
phrase. Passkey enrollment must verify the password by importing the profile,
and the host should bind the passkey envelope to the complete serialized
profile. A passkey only unwraps the local password; it is not an ML-DSA
transaction signer or a substitute for keeping the LFR2 recovery phrase and
backup password safe.

The `leofcoin:pq` chain must use ML-DSA-87 validation and accommodate its
larger public keys and signatures. Making this wallet PQ does not upgrade
classical chain consensus, transport encryption, or BLS/DKG/ECDH components;
those require separate protocol migrations. Do not treat the experimental PQ
chain prototype as a production migration.

## Build for browser
rollup.config.js
```js
import { nodeResolve } from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import json from '@rollup/plugin-json';
import builtins from 'rollup-plugin-polyfill-node';

export default {
    input: [
      './node_modules/multi-wallet/exports/index.js'
    ],
    output: {
      format: 'es',
      dir: './dist',
    },
    plugins: [nodeResolve(), commonjs(), json(), builtins()],
  }
```

## LICENSE
Copyright (c) 2019 vandeurenglenn

## Separate H2 research wallet (local source candidate)

The explicit `@leofcoin/multi-wallet/pq-h2` subpath exposes
`PqH2Wallet`, an offline research-only successor provider. Ordinary v8 and
its LFR2 recovery format, digest API and historical identities are unchanged.
H2 uses distinct HKDF key/recovery domains, an LFR3-versioned 30-word
research recovery phrase, the distinct LFH2 authenticated backup envelope,
and encrypted profile metadata bound to its expected research chain.
A recovery phrase is key recovery, not proof of chain trust: a recovered
wallet must explicitly bind to an independently validated genesis. A
bound wallet cannot rebind; import and unlock verify the encrypted chain
and account identity. H2 has no ordinary 32-byte digest signing API.

```ts
import { PqH2Wallet } from '@leofcoin/multi-wallet/pq-h2'
// Use only the isolated research profile. Supply actual canonical message bytes.
const wallet = new PqH2Wallet()
const researchRecovery = await wallet.generate()
wallet.bindChainId(validatedResearchChainId)
const signature = wallet.signPreimage('transaction', canonicalResearchFrame)
```

The six permitted purposes are transaction, producer, proposal, prevote,
precommit and the distinct round-proposal envelope (full signed valid-round
proof). Vote/proposal purposes also require the expected validator-contract
ID. The wallet verifies the fixed inner scope prefix, not consensus authorization.
The narrow validator matches the canonical LFC1 outer frame and correct
inner message codec/version before signing the complete framed bytes using
pure ML-DSA-87 with its exact chain context. It does not interpret transaction
economics, verify user approval, or enforce consensus authorization. No
production runtime or wallet UI takes this path. This is not a public release;
new package versions, reviewed custody parameters and complete protocol
migration remain required.

### Compact H3 research and testnet wallet

The explicit `@leofcoin/multi-wallet/pq-h3` profile uses a distinct H3 chain and key/recovery/signing domain (LFR4 / LFH3). `selectedAccount` is a checksummed compact SHA3-384 digest (at most 76 characters); the 2592-byte ML-DSA-87 public key remains separate. The exported profile stores just the address, not a duplicate wallet ID or public key. An address validates syntax and checksum, not ownership: a verifier must recompute the full digest from its public-key witness and verify the full ML-DSA signature. `@leofcoin/multi-wallet/pq-h3-address` exposes the explicit codec and binding helpers. Existing H2 and v8 envelopes cannot be silently imported or rebound. This explicit research/testnet profile is not mainnet-ready and does not change the default wallet.

H3 additionally supports the typed admission and roster proof frames. `authorizeValidatorPeer(localPeer, remotePeer, challenge)` signs a distinct fixed-size challenge bound to the wallet chain and two authenticated peer identities; the verifier must generate a fresh 64-byte challenge, validate the full public-key/address binding and signature, and independently verify certified validator eligibility. Peer authentication is not authorization to vote. `authorizeChatDevice` remains a separate bounded, domain-separated authorization. Keep testnet custody separate from real funds.

H3 v9 canonical account addresses use `lfc:` followed by the same checksummed
SHA3-384 digest encoding. Earlier `lfc3` profiles belong to the previous H3
testnet and are not accepted as v9 profiles. The full ML-DSA-87 public key
and chain-specific signature witness remain required. No in-place migration.
