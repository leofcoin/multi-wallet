# @leofcoin/multi-wallet

One canonical compact post-quantum wallet for Leofcoin. The default export,
`MultiWallet` and `PqWallet` all refer to the **same** implementation. There
are no classical wallets, H2 wallets, legacy PQ digest-signing wallets or
multiple address/payment-address formats in this package.

## Install and use

```sh
npm install @leofcoin/multi-wallet
```

```js
import MultiWallet, { generateSecurePassword, assertPqAddress } from '@leofcoin/multi-wallet'

const wallet = new MultiWallet(0) // optional uint32 account index
const recoveryPhrase = await wallet.generate()
// Keep the complete 30-word recoveryPhrase private and offline.
wallet.bindChainId(validatedChainId) // independently verified full chain ID
const address = wallet.selectedAccount // compact lfc: address; share only this
assertPqAddress(address)
const backupPassword = generateSecurePassword()
// Keep the password safely; it is required to open the encrypted backup.
const profile = await wallet.exportProfile(backupPassword)
// Store JSON.stringify(profile) in a private local backup, not public storage.
```

To restore the current wallet from its encrypted profile:

```js
import PqWallet from '@leofcoin/multi-wallet'

const restored = new PqWallet()
await restored.importProfile(backupPassword, profile, validatedChainId)
// Alternatively: recover(recoveryPhrase), then bindChainId(validatedChainId).
```

`signPreimage(purpose, bytes, validatorContract?)` and `verifyPreimage(...)`
require the canonical typed full preimage of the matching Leofcoin protocol
message. Use the chain's qualified codec to construct that preimage. This
wallet intentionally has no unrestricted `sign(digest)` API. The supported
purposes cover transfers, validator admission, immutable record publication,
block producers, and typed quorum/round proofs. `authorizeValidatorPeer()`
and `authorizeChatDevice()` create narrowly scoped, chain-bound proofs for a
validator peer challenge and temporary chat device. They do not authorize a
transaction or export signing secrets.

The `lfc:` account is a canonical, checksum-encoded SHA3-384 digest of the
2592-byte ML-DSA-87 public key. Validation of the full key witness remains
mandatory before verifying a signature. A checksum detects accidental address
corruption, not recipient fraud. Verify the intended chain and recipient.

## Recovery and encrypted backup

This version uses only the existing current `LFR4` recovery format: 256 bits
of random entropy, a format version, account index and checksum encoded as 30
words from the BIP39 English word list. **It is not a BIP39 mnemonic.** There
is no additional recovery passphrase and no compatibility bypass. The phrase
is a complete bearer secret; never share or upload it.

The `LFH3` authenticated backup envelope uses the unchanged scrypt parameters
(N=2^15, r=8, p=1) and AES-256-GCM. Encrypted profiles retain the exact format,
network, scheme, chain ID, account index, address and encrypted backup of the
v9 compact wallet. They do not contain the plaintext password, recovery seed,
private key or repeated wallet ID. Import rejects a different chain, invalid
password, altered identity or noncanonical envelope; failed unlock does not
replace the locked wallet. `lock()` and `destroy()` clear live private bytes.

QR transport is still the exact encrypted profile JSON. A host/CLI may render
it as a QR code locally, and a browser can scan it locally and import only
after explicit confirmation and password entry. The QR is an encrypted
backup: keep it private and share neither it nor its password publicly.
The wallet package does not access cameras, send messages, broadcast
transactions, or store profiles on a server.

`generateSecurePassword()` uses `crypto.getRandomValues`, defaults to 64
characters (384 bits of entropy), supports lengths 12–1024, and never falls
back to insecure randomness. A high-entropy unique password is essential;
satisfying the minimum length alone is not enough. Keep your backup and its
password separate and retain offline recovery details.

## Major version upgrade

Version 10 is a breaking **API cleanup**, not a chain or key migration. It
makes the current v9 compact `lfc:` PQ research wallet the sole root API.
Existing v9 compact `lfc:` profiles, backup QR payloads and LFR4 phrases restore
the identical account and public key with the same validated chain ID. There
is no automatic reinterpretation of obsolete LFR2/LFR3, `lfc3` or legacy
profiles. Keep historical versions isolated if you need to open their data.

- `new MultiWallet(accountIndex)` and `new PqWallet(accountIndex)` select the
  canonical wallet; an old network-string constructor is rejected.
- Root functions/constant names are now generic (`pqAddress`, `PQ_NETWORK`,
  `PQ_RECOVERY_FORMAT`, etc.).
- `/pq-h3` and `/pq-h3-address` are small compatibility re-exports of the
  **same** current implementation, not separate wallets. They support an
  orderly source-level upgrade of existing v9 compact-wallet consumers.
- `/pq-h2`, legacy payment-address codecs, arbitrary digest signing and older
  recovery implementations are removed. v9 compatibility is tested using a
  pinned test-only dependency; it is not installed with the runtime package.

The chain namespace remains `leofcoin:pq-research-h3` and its wire, backup,
recovery and signature domains are unchanged. The updated package must still
be used with independently validated compatible consensus and transport.
These are experimental testnet cryptographic components, not an independent
security audit or a claim that mainnet is ready.

## License

MIT

### Certified checkpoint signing (10.2.0 candidate)

The `checkpoint` validator-only `signPreimage` / `verifyPreimage` purpose
accepts exactly the canonical `h3-post-state-checkpoint:v1` thirteen-field
frame under the existing chain and validator-contract signing domain. It
validates canonical integer/length encodings, chain and block scope, bounded
state chunk manifest, sorted unique ML-DSA-87 next-roster keys and their
recomputed roster digest. It does not expose a generic signer or authorize a
checkpoint by itself: validators must derive the actual complete finalized
state independently and persist their anti-equivocation decision before
signing. Existing wallet identity, recovery, encrypted profiles, signatures
and other purposes are unchanged. Public chain activation is separate.
