import { PURPOSE, TRANSPORT } from '~/src/constants.js'

/** @type {Set<PurposeType>} */
const transportMustBeEmail = new Set([
  PURPOSE.SIGNIN_VERIFY_EMAIL,
  PURPOSE.ACCOUNT_CHANGE_EMAIL_VERIFY_EMAIL,
  PURPOSE.ACCOUNT_CHANGE_PHONE_VERIFY_EMAIL,
  PURPOSE.ACCOUNT_DELETE_ACCOUNT_VERIFY_EMAIL,
  PURPOSE.RECOVERY_VERIFY_EMAIL
])

/** @type {Set<PurposeType>} */
const transportMustBeSms = new Set([
  PURPOSE.ACCOUNT_CHANGE_EMAIL_VERIFY_PHONE,
  PURPOSE.RECOVERY_VERIFY_PHONE
])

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
 * @param {PurposeType} purpose
 * @returns {TransportType | undefined}
 */
export function getTransportType(purpose) {
  if (transportMustBeEmail.has(purpose)) {
    return TRANSPORT.EMAIL
  }
  if (transportMustBeSms.has(purpose)) {
    return TRANSPORT.SMS
  }
  return undefined
}

/**
 * @import { PurposeType, TransportType } from '~/src/constants.js'
 */
