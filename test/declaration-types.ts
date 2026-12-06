import MultiWallet, {
  generateSecurePassword,
  MIN_PASSWORD_LENGTH,
  PqWallet,
  PQ_RECOVERY_FORMAT,
} from '../exports/index.js'
import LegacyMultiWallet from '../exports/legacy.js'

declare const wallet: LegacyMultiWallet
declare const encoded: string
declare const pqWallet: PqWallet
declare const quantumWallet: MultiWallet
const account = wallet.hdnode.fromBase58(encoded, wallet.network)
const pqAddress: Promise<string> = pqWallet.address
const generatedPqRecovery: Promise<string> = pqWallet.generate()
const recoveredPqWallet: Promise<void> = pqWallet.recover('recovery words')
const verifiedPqSignature: Promise<boolean> = quantumWallet.verify(
  new Uint8Array(),
  new Uint8Array(32),
)
const generatedMnemonic: Promise<string> = wallet.generate('test BIP39 passphrase')
const generatedPassword: string = generateSecurePassword()
const minimumPasswordLength: number = MIN_PASSWORD_LENGTH
// @ts-expect-error Mnemonic generation requires an explicit passphrase.
wallet.generate()
// @ts-expect-error Mnemonic recovery requires an explicit passphrase.
wallet.recover(encoded)
// @ts-expect-error PQ recovery phrases do not use a generation passphrase.
pqWallet.generate('passphrase')
const pqRecoveryFormat: 'LFR2' = PQ_RECOVERY_FORMAT
void account
void pqAddress
void generatedPqRecovery
void recoveredPqWallet
void generatedMnemonic
void generatedPassword
void minimumPasswordLength
void pqRecoveryFormat
