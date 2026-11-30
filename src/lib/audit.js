// @ts-expect-error - no types available for '@defra/cdp-auditing'
import { audit } from '@defra/cdp-auditing'

import {
  publishAccountDeletionEvent,
  publishAccountRecoveredEvent,
  publishEmailAddressUpdatedEvent,
  publishPhoneNumberUpdatedEvent,
  publishRegistrationEvent,
  publishSignOutEvent,
  publishSuccessfulSignInEvent,
  publishTooManyOtpsRequestedEvent
} from '~/src/messaging/publish.js'

/**
 * Audit event names. Each name is the event as it appears in the audit
 * record, so downstream consumers can filter on it.
 */
export const AUDIT_EVENT = {
  ACCOUNT_DELETED: 'AccountDeleted',
  EMAIL_CHANGED: 'EmailChanged',
  PHONE_CHANGED: 'PhoneChanged',
  OTP_ISSUED: 'OtpIssued',
  OTP_LOCKED_OUT: 'OtpLockedOut',
  SIGN_IN: 'SignIn',
  SIGN_OUT: 'SignOut',
  REGISTRATION: 'Registration',
  ACCOUNT_RECOVERED: 'AccountRecovered',
  RECOVERY_PHONE_OTP_REQUESTED: 'RecoveryPhoneOtpRequested',
  RECOVERY_EMAIL_OTP_REQUESTED: 'RecoveryEmailOtpRequested',
  RECOVERY_DETAILS_NOT_MATCHED: 'RecoveryDetailsNotMatched'
}

/**
 * Writes one audit record. Every event goes through here rather than the
 * CDP audit logger directly, so the email is always present and every record
 * has the same shape. The library stamps the time and the platform adds the
 * service name and version, so we don't have to log those explicitly.
 *
 * Use this directly only for events that happen before an account exists.
 * Anything that acts on an account goes through auditAccountEvent.
 * @param {string} event
 * @param {string} email
 * @param {Record<string, string>} fields
 */
function auditEvent(event, email, fields) {
  audit({ event, email, ...fields })
}

/**
 * Writes one audit record for an event that acts on an account.
 * @param {string} event
 * @param {string} accountId - the account `_id`, which is also the OIDC `sub`
 * @param {string} email
 * @param {Record<string, string>} [fields]
 */
function auditAccountEvent(event, accountId, email, fields = {}) {
  auditEvent(event, email, { accountId, ...fields })
}

/**
 * A one-time code was issued and sent to an email address. Recorded per
 * request, so a resend is its own event — the trail shows how many codes
 * went to an address and for which interaction.
 * @param {string} uid - the interaction the code belongs to
 * @param {string} email - the address the code was sent to (or account email if sent to phone)
 * @param {string} [phone] - the phone number the code was sent to
 */
export function auditOtpIssued(uid, email, phone) {
  if (phone) {
    auditEvent(AUDIT_EVENT.OTP_ISSUED, email, { uid, phone })
  } else {
    auditEvent(AUDIT_EVENT.OTP_ISSUED, email, { uid })
  }
}

/**
 * A user changed their email address (on their logged-in account)
 * @param {string} accountId - the account `_id`, which is also the OIDC `sub`
 * @param {string} oldEmail - the old email address
 * @param {string} newEmail - the new email address
 */
export async function auditEmailChanged(accountId, oldEmail, newEmail) {
  auditAccountEvent(AUDIT_EVENT.EMAIL_CHANGED, accountId, newEmail, {
    oldEmail,
    newEmail
  })
  await publishEmailAddressUpdatedEvent(accountId, oldEmail, newEmail)
}

/**
 * A user changed their phone number (on their logged-in account)
 * @param {string} accountId - the account `_id`, which is also the OIDC `sub`
 * @param {string} email - the email address
 * @param {string} oldPhone - the old phone number
 * @param {string} newPhone - the new phone number
 */
export async function auditPhoneChanged(accountId, email, oldPhone, newPhone) {
  auditAccountEvent(AUDIT_EVENT.PHONE_CHANGED, accountId, email, {
    oldPhone,
    newPhone
  })
  await publishPhoneNumberUpdatedEvent(accountId, email, oldPhone, newPhone)
}

/**
 * An email address asked for more codes than the limit allows and is now
 * locked out. Recorded once, when the lockout starts: the requests refused
 * while it holds leave no OtpIssued record, so the trail reads as the
 * lockout followed by silence.
 * @param {string} uid - the interaction the limit was reached on
 * @param {PurposeType} purpose - the purpose for which the OTP was requested
 * @param {string} target - the address or phone that is locked out
 * @param {Date} lockedUntil - when the address may request a code again
 */
export async function auditOtpLockout(uid, purpose, target, lockedUntil) {
  auditEvent(AUDIT_EVENT.OTP_LOCKED_OUT, target, {
    uid,
    lockedUntil: lockedUntil.toISOString()
  })
  await publishTooManyOtpsRequestedEvent(purpose, target, uid)
}

/**
 * A user authenticated and is signed in
 * @param {string} accountId - the account `_id`, which is also the OIDC `sub`
 * @param {string} email
 * @param {string} uid - the interaction signed in on, tying the sign-in back
 * to the OtpIssued record for the code that granted it
 */
export async function auditSignIn(accountId, email, uid) {
  auditAccountEvent(AUDIT_EVENT.SIGN_IN, accountId, email, { uid })
  await publishSuccessfulSignInEvent(accountId, email, uid)
}

/**
 * A user's session ended (signed out)
 * @param {string} accountId - the account `_id`, which is also the OIDC `sub`
 * @param {string} email
 */
export async function auditSignOut(accountId, email) {
  auditAccountEvent(AUDIT_EVENT.SIGN_OUT, accountId, email)
  await publishSignOutEvent(accountId, email)
}

/**
 * A new account was created
 * @param {string} accountId
 * @param {string} email
 * @param {string} phone - E.164
 */
export async function auditRegistration(accountId, email, phone) {
  auditAccountEvent(AUDIT_EVENT.REGISTRATION, accountId, email, { phone })
  await publishRegistrationEvent(accountId, email, phone)
}

/**
 * An account was deleed
 * @param {string} accountId
 * @param {string} email
 */
export async function auditAccountDeleted(accountId, email) {
  auditAccountEvent(AUDIT_EVENT.ACCOUNT_DELETED, accountId, email)
  await publishAccountDeletionEvent(accountId, email)
}

/**
 * A user who could not access their email address proved who they are with
 * their phone number and changed the email address on their account.
 * @param {string} uid - the interaction the recovery was completed on
 * @param {string} accountId - the account `_id`, which is also the OIDC `sub`
 * @param {string} phone - the phone number the security code was sent to
 * @param {string} oldEmail - the email address before the recovery
 * @param {string} newEmail - the new, verified email address
 */
export async function auditAccountRecovered(
  uid,
  accountId,
  phone,
  oldEmail,
  newEmail
) {
  auditAccountEvent(AUDIT_EVENT.ACCOUNT_RECOVERED, accountId, newEmail, {
    uid,
    phone,
    oldEmail,
    newEmail
  })
  await publishAccountRecoveredEvent(uid, accountId, phone, oldEmail, newEmail)
}

/**
 * A security code was sent to the phone number of an account, so that the
 * user can recover the account. Written only when the details match.
 * @param {string} uid - the interaction the code belongs to
 * @param {string} accountId
 * @param {string} email - the email address on the account
 * @param {string} phone - the phone number the code was sent to
 * @param {number} requestCount - the number of codes requested for the phone number in the current window
 */
export function auditRecoveryPhoneOtpRequested(
  uid,
  accountId,
  email,
  phone,
  requestCount
) {
  auditAccountEvent(
    AUDIT_EVENT.RECOVERY_PHONE_OTP_REQUESTED,
    accountId,
    email,
    {
      uid,
      phone,
      requestCount: String(requestCount)
    }
  )
}

/**
 * A security code was sent to the new email address in the recovery journey.
 * @param {string} uid - the interaction the code belongs to
 * @param {string} accountId
 * @param {string} email - the new email address the code was sent to
 * @param {number} requestCount - the number of codes requested for the address in the current window
 */
export function auditRecoveryEmailOtpRequested(
  uid,
  accountId,
  email,
  requestCount
) {
  auditAccountEvent(
    AUDIT_EVENT.RECOVERY_EMAIL_OTP_REQUESTED,
    accountId,
    email,
    {
      uid,
      requestCount: String(requestCount)
    }
  )
}

/**
 * The email address and phone number entered to recover an account do not
 * match an account. Nothing was sent.
 * @param {string} uid
 * @param {string} email - the email address as entered (lower case)
 * @param {string} phone - the phone number entered, in E.164 format
 */
export function auditRecoveryDetailsNotMatched(uid, email, phone) {
  auditEvent(AUDIT_EVENT.RECOVERY_DETAILS_NOT_MATCHED, email, { uid, phone })
}

/**
 * @import { PurposeType } from '~/src/constants.js'
 */
