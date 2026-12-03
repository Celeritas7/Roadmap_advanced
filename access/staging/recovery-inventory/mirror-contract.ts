// Source-test adapter only. The isolated fixture copies completion-contract.ts
// flat into src/store, where the normal mirror-contract.ts already provides this
// helper. Do not copy this adapter over that generated runtime module.
export {mirrorAddressKey} from '../mirror-contract.ts'
