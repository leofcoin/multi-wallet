import MultiWallet, {
  generateSecurePassword,
  MIN_PASSWORD_LENGTH,
  PqWallet,
  PQ_RECOVERY_FORMAT,
  encodePqPaymentAddress,
  decodePqPaymentAddress,
} from '../exports/index.js'
declare const pqWallet: PqWallet
declare const quantumWallet: MultiWallet
const pqAddress: Promise<string> = pqWallet.address
const pqPaymentAddress: string = pqWallet.paymentAddress
const pqPaymentKey: Uint8Array = decodePqPaymentAddress(pqPaymentAddress)
const beaconKey: Uint8Array = pqWallet.deriveBeaconStorageKey()
const encodedPqPaymentAddress: string = encodePqPaymentAddress(pqPaymentKey)
const generatedPqRecovery: Promise<string> = pqWallet.generate()
const recoveredPqWallet: Promise<void> = pqWallet.recover('recovery words')
const verifiedPqSignature: Promise<boolean> = quantumWallet.verify(
  new Uint8Array(),
  new Uint8Array(32),
)
const generatedPassword: string = generateSecurePassword()
const minimumPasswordLength: number = MIN_PASSWORD_LENGTH
// @ts-expect-error PQ recovery phrases do not use a generation passphrase.
pqWallet.generate('passphrase')
// @ts-expect-error PQ recovery phrases do not use a passphrase.
pqWallet.recover('recovery words', 'passphrase')
const pqRecoveryFormat: 'LFR2' = PQ_RECOVERY_FORMAT
void pqAddress
void encodedPqPaymentAddress
void beaconKey
void generatedPqRecovery
void recoveredPqWallet
void generatedPassword
void minimumPasswordLength
void pqRecoveryFormat

import { PqH2Wallet, type PqH2Purpose, type PqH2WalletProfile } from '../exports/pq-h2-wallet.js'
declare const h2: PqH2Wallet
declare const h2Profile: PqH2WalletProfile
const purpose: PqH2Purpose = 'transaction'
const fullSignature: Uint8Array = h2.signPreimage(purpose,new Uint8Array())
const fullVerified: boolean = h2.verifyPreimage(purpose,fullSignature,new Uint8Array())
const fullImport: Promise<void> = h2.importProfile('password',h2Profile,'chainId')
// @ts-expect-error H2 deliberately has no legacy digest signing API.
h2.sign(new Uint8Array(32))
// @ts-expect-error Explicit independently validated expected chain required.
h2.importProfile('password',h2Profile)
void fullVerified
void fullImport

import { PqH3Wallet, type PqH3WalletProfile } from '../exports/pq-h3-wallet.js'
import { pqH3Address, pqH3BoundPublicKey } from '../exports/pq-h3-address.js'
declare const h3: PqH3Wallet
declare const h3Profile: PqH3WalletProfile
const compactAddress: string = pqH3Address(h3.publicKey)
const matchingPublicKey: Uint8Array = pqH3BoundPublicKey(compactAddress, h3.publicKey)
const h3Import: Promise<void> = h3.importProfile('password', h3Profile, 'chainId')
// @ts-expect-error H3 does not serialize duplicate wallet identifiers.
h3Profile.walletId
// @ts-expect-error H3 deliberately has no legacy digest signing API.
h3.sign(new Uint8Array(32))
void matchingPublicKey
void h3Import
