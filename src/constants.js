/**
 * OTP purposes. A purpose names the full authority a code grants in
 * JOURNEY_CHALLENGE form, so it captures both the journey and the challenge
 * together (see the spec's purpose naming rule). Codes are isolated per
 * {uid, purpose}, so each new challenge gets its own entry.
 * @type {{ SIGNIN_VERIFY_EMAIL: 'SIGNIN_VERIFY_EMAIL', ACCOUNT_CHANGE_EMAIL_VERIFY_PHONE: 'ACCOUNT_CHANGE_EMAIL_VERIFY_PHONE',   ACCOUNT_CHANGE_EMAIL_VERIFY_EMAIL: 'ACCOUNT_CHANGE_EMAIL_VERIFY_EMAIL', ACCOUNT_CHANGE_PHONE_VERIFY_EMAIL: 'ACCOUNT_CHANGE_PHONE_VERIFY_EMAIL', ACCOUNT_DELETE_ACCOUNT_VERIFY_EMAIL: 'ACCOUNT_DELETE_ACCOUNT_VERIFY_EMAIL', RECOVERY_VERIFY_PHONE: 'RECOVERY_VERIFY_PHONE', RECOVERY_VERIFY_EMAIL: 'RECOVERY_VERIFY_EMAIL'}}
 */
export const PURPOSE = {
  SIGNIN_VERIFY_EMAIL: 'SIGNIN_VERIFY_EMAIL',
  ACCOUNT_CHANGE_EMAIL_VERIFY_PHONE: 'ACCOUNT_CHANGE_EMAIL_VERIFY_PHONE',
  ACCOUNT_CHANGE_EMAIL_VERIFY_EMAIL: 'ACCOUNT_CHANGE_EMAIL_VERIFY_EMAIL',
  ACCOUNT_CHANGE_PHONE_VERIFY_EMAIL: 'ACCOUNT_CHANGE_PHONE_VERIFY_EMAIL',
  ACCOUNT_DELETE_ACCOUNT_VERIFY_EMAIL: 'ACCOUNT_DELETE_ACCOUNT_VERIFY_EMAIL',
  RECOVERY_VERIFY_PHONE: 'RECOVERY_VERIFY_PHONE',
  RECOVERY_VERIFY_EMAIL: 'RECOVERY_VERIFY_EMAIL'
}

/**
 * @typedef {typeof PURPOSE[keyof typeof PURPOSE]} PurposeType
 */

/**
 * OTP requests can be sent over any of these transport types.
 * @type {{ EMAIL: 'EMAIL', SMS: 'SMS' }}
 */
export const TRANSPORT = {
  EMAIL: 'EMAIL',
  SMS: 'SMS'
}

/**
 * @typedef {typeof TRANSPORT[keyof typeof TRANSPORT]} TransportType
 */

/**
 * Sign-in service result statuses, returned to the route handlers.
 * @type {{ INVALID: 'invalid', INVALID_CODE_FORMAT: 'invalid-code-format', INVALID_CODE_CONSUMED_OR_EXPIRED: 'invalid-code-consumed-or-expired', PHONE_REQUIRED: 'phone-required', SIGNED_IN: 'signed-in', INVALID_PHONE: 'invalid-phone', OTP_ISSUED: 'otp-issued', LOCKED_OUT: 'locked-out', ALREADY_IN_USE: 'already-in-use', SAME_AS_CURRENT: 'same-as-current', VALID: 'valid', NOT_MATCHED: 'not-matched' }}
 */
export const STATUS = {
  INVALID: 'invalid',
  INVALID_CODE_FORMAT: 'invalid-code-format',
  INVALID_CODE_CONSUMED_OR_EXPIRED: 'invalid-code-consumed-or-expired',
  PHONE_REQUIRED: 'phone-required',
  SIGNED_IN: 'signed-in',
  INVALID_PHONE: 'invalid-phone',
  OTP_ISSUED: 'otp-issued',
  LOCKED_OUT: 'locked-out',
  ALREADY_IN_USE: 'already-in-use',
  SAME_AS_CURRENT: 'same-as-current',
  VALID: 'valid',
  NOT_MATCHED: 'not-matched'
}

/**
 * The email domain of test accounts. No mailbox exists on this domain, so an
 * address on it can only belong to an automated test.
 *
 * The value is fixed here rather than read from config, so that a change to
 * it needs a code review as well as a deployment.
 */
export const TEST_EMAIL_DOMAIN = 'example.forms.defra.gov.uk'

export const EN_GB = 'en-GB'
export const CY = 'cy'
