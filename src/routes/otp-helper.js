import { PURPOSE } from '~/src/constants.js'

/**
 * Purposes that only the /recovery routes may issue or verify. The general
 * /otp/request and /otp/verify routes refuse them, because those routes let
 * the caller name the account.
 * @type {Set<PurposeType>}
 */
const recoveryPurposes = new Set([
  PURPOSE.RECOVERY_VERIFY_PHONE,
  PURPOSE.RECOVERY_VERIFY_EMAIL
])

/**
 * @param {PurposeType} purpose
 */
export function isRecoveryPurpose(purpose) {
  return recoveryPurposes.has(purpose)
}

/**
 * @import { PurposeType } from '~/src/constants.js'
 */
