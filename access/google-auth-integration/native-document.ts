// Imported only after the actual SDK session and getUser response agree.
// The alias names preserve the exact previously qualified controllers; neither
// identity nor credentials are taken from a test session or a query parameter.
import {authGate,fixtureOrigin} from './auth-client.ts'
export {fixtureOrigin}
export const documentAccount=authGate.boundDocument()
export const fixtureOwner=documentAccount.snapshot().owner!
