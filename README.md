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
const address = await wallet.address;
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

## Legacy classical wallet

Existing BIP32/secp256k1 wallets are isolated behind the explicit legacy
subpath. This API remains for restoring or migrating existing classical
wallets; it is **not quantum-resistant**.

```js
import { generateSecurePassword } from '@leofcoin/multi-wallet';
import LegacyMultiWallet from '@leofcoin/multi-wallet/legacy';

const wallet = new LegacyMultiWallet('leofcoin');
const bip39Passphrase = generateSecurePassword();
const mnemonic = await wallet.generate(bip39Passphrase);
```

Legacy mnemonic generation uses the English BIP39 wordlist with 256 bits of
entropy (24 words), then derives classical BIP32/secp256k1 keys.
`generate()` and `recover()` require an explicit BIP39 passphrase of at least
12 characters; it must be identical during recovery. The same minimum applies
to legacy wallet encryption and backup passwords.

`generateSecurePassword()` creates a 64-character password using
`crypto.getRandomValues` (384 bits of entropy). It accepts a custom length from
12 to 1024 characters and throws if secure randomness is unavailable; it never
falls back to `Math.random()`. Store the generated password securely; it is
intentionally too long to memorize.

The default wallet does not expose BIP32 account/address derivation, WIF, or
MultiWIF. Use the legacy subpath only for existing classical chains and
wallets. Moving funds to a PQ address requires the destination chain to accept
ML-DSA-87 transactions.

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

`recover()` also accepts existing 24-word BIP39 phrases created by the former
PQ wallet when given their original BIP39 passphrase. Those phrases do not
encode an account index, so construct `PqWallet` with the original index before
recovering them. New `LFR2` phrases encode their account index and do not use a
separate passphrase. An encrypted seed backup can also restore the wallet with
its separate backup password.

The password passed to `export()`, `import()`, `lock()`, or `unlock()` protects
the encrypted backup using scrypt (N=2^15, r=8, p=1) and AES-256-GCM. Use a
unique, high-entropy password; a password meeting only the 12-character
minimum can still be guessable.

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
