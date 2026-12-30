import MultiWallet, {
  PqWallet, generateSecurePassword, MIN_PASSWORD_LENGTH,
  PQ_RECOVERY_FORMAT, PQ_NETWORK, pqAddress, pqBoundPublicKey,
  type PqPurpose, type PqWalletProfile,
} from '@leofcoin/multi-wallet'
import { PqH3Wallet, type PqH3WalletProfile } from '@leofcoin/multi-wallet/pq-h3'
import { pqH3Address } from '@leofcoin/multi-wallet/pq-h3-address'

declare const wallet: PqWallet
declare const profile: PqWalletProfile
const quantumWallet: MultiWallet = wallet
const compatible: PqH3Wallet = wallet
const compatibleProfile: PqH3WalletProfile = profile
const address: string = pqAddress(wallet.publicKey)
const compatAddress: string = pqH3Address(wallet.publicKey)
const matchingPublicKey: Uint8Array = pqBoundPublicKey(address,wallet.publicKey)
const purpose: PqPurpose = 'transaction'
const generated: Promise<string> = wallet.generate()
const recovered: Promise<void> = wallet.recover('recovery words')
const signature: Uint8Array = wallet.signPreimage(purpose,new Uint8Array())
const verified: boolean = wallet.verifyPreimage(purpose,signature,new Uint8Array())
const imported: Promise<void> = wallet.importProfile('password',profile,'chainId')
const peerProof: Uint8Array = wallet.authorizeValidatorPeer('local','remote',new Uint8Array(64))
const chatProof: Uint8Array = wallet.authorizeChatDevice(new Uint8Array(2592),new Uint8Array(1568),1,2)
const password: string = generateSecurePassword()
const minimum: number = MIN_PASSWORD_LENGTH
const recoveryFormat: 'LFR4' = PQ_RECOVERY_FORMAT
const network: 'leofcoin:pq-research-h3' = PQ_NETWORK
// @ts-expect-error The current PQ wallet has no unrestricted digest API.
wallet.sign(new Uint8Array(32))
// @ts-expect-error Explicit independently validated expected chain is required.
wallet.importProfile('password',profile)
// @ts-expect-error No duplicate wallet identifier in the encrypted profile.
profile.walletId
// @ts-expect-error LFR4 has no generation passphrase.
wallet.generate('passphrase')
// @ts-expect-error LFR4 has no recovery passphrase.
wallet.recover('recovery words','passphrase')
// @ts-expect-error The root constructor takes an account index, not an old network selector.
new MultiWallet('leofcoin:pq',0)
void [quantumWallet,compatible,compatibleProfile,address,compatAddress,matchingPublicKey,generated,recovered,verified,imported,peerProof,chatProof,password,minimum,recoveryFormat,network]
