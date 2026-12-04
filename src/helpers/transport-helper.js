import { PURPOSE, TRANSPORT } from '~/src/constants.js'

/**
 * The transport a code for each purpose goes by. Every purpose has one, so
 * the type check fails when a purpose is added without a transport.
 * @type {Record<PurposeType, TransportType>}
 */
const transportForPurpose = {
  [PURPOSE.SIGNIN_VERIFY_EMAIL]: TRANSPORT.EMAIL,
  [PURPOSE.ACCOUNT_CHANGE_EMAIL_VERIFY_PHONE]: TRANSPORT.SMS,
  [PURPOSE.ACCOUNT_CHANGE_EMAIL_VERIFY_EMAIL]: TRANSPORT.EMAIL,
  [PURPOSE.ACCOUNT_CHANGE_PHONE_VERIFY_EMAIL]: TRANSPORT.EMAIL,
  [PURPOSE.ACCOUNT_DELETE_ACCOUNT_VERIFY_EMAIL]: TRANSPORT.EMAIL,
  [PURPOSE.RECOVERY_VERIFY_PHONE]: TRANSPORT.SMS,
  [PURPOSE.RECOVERY_VERIFY_EMAIL]: TRANSPORT.EMAIL
}

/**
 * @param {PurposeType} purpose
 * @returns {TransportType}
 */
export function getTransportType(purpose) {
  return transportForPurpose[purpose]
}

/**
 * @import { PurposeType, TransportType } from '~/src/constants.js'
 */
