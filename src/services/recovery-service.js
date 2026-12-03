import { setUserId } from '@defra/forms-common'
import { IdentityRecoveryNotMatchedReason } from '@defra/forms-model'

import { config } from '~/src/config/index.js'
import { PURPOSE, STATUS, TRANSPORT } from '~/src/constants.js'
import { logger } from '~/src/helpers/logging/logger.js'
import {
  auditAccountRecovered,
  auditRecoveryDetailsNotMatched,
  auditSignIn
} from '~/src/lib/audit.js'
import { normaliseMobile } from '~/src/lib/phone.js'
import { runInTransaction } from '~/src/lib/transaction.js'
import * as accountsRepository from '~/src/repositories/accounts-repository.js'
import { endAccountSessions } from '~/src/repositories/oidc-repository.js'
import * as otpsRepository from '~/src/repositories/otps-repository.js'
import { applyEmailChange } from '~/src/services/account-service.js'
import { checkCode, issueCode } from '~/src/services/otp-service.js'
import { isTestAddress } from '~/src/services/test-otp-service.js'

const OTP_TTL_SECONDS = config.get('otp.ttlSeconds')

// Account recovery ("I can't access my email").
//
// The user gives the email address and phone number they signed in with.
// The account is found by its email address and the phone number is the
// check. A code goes by SMS to that number; once it is verified the user
// gives a new email address, which is verified with a second code. The
// email address is changed and the user is signed in.
//
// When the email address and phone number do not match an account, the
// first step answers not-matched and sends nothing, so that the user can
// enter different details or register.
//
// The account is never named by the caller: it is found from the email
// address in the first step and read from the OTP records after that.

/**
 * @typedef {object} MessageOptions
 * @property {string} language - the language for the messages
 * @property {string} [serviceName] - the name of the form, for the messages
 */

/**
 * Converts a phone number to E.164. Ofcom test numbers are accepted here, so
 * that a test number entered with the email address of a real account is a
 * mismatch rather than a format error.
 * @param {string} phone
 * @returns {string | null} null when it is not a mobile phone number
 */
function toE164(phone) {
  try {
    return normaliseMobile(phone, true)
  } catch {
    return null
  }
}

/**
 * Issues the SMS code for the recovery
 * @param {string} uid
 * @param {string} phone - E.164
 * @param {WithId<AccountDocument>} account - the matched account
 * @param {MessageOptions} options
 */
async function issuePhoneCode(uid, phone, account, options) {
  const testAccountEmail = isTestAddress(account.email)
    ? account.email
    : undefined

  const result = await issueCode({
    uid,
    purpose: PURPOSE.RECOVERY_VERIFY_PHONE,
    target: phone,
    transport: TRANSPORT.SMS,
    accountId: account._id,
    language: options.language,
    serviceName: options.serviceName,
    auditEmail: account.email,
    testAccountEmail
  })

  if (result.status === STATUS.LOCKED_OUT) {
    return result
  }

  return { status: STATUS.OTP_ISSUED }
}

/**
 * Checks only the format of a phone number, with the same rule as
 * startRecovery. It reads no data, sends nothing and counts no request, so
 * the first page can show a phone number error together with an email
 * address error.
 * @param {string} phone
 * @returns {{ status: 'valid' } | { status: 'invalid-phone' }}
 */
export function checkPhone(phone) {
  return toE164(phone)
    ? { status: STATUS.VALID }
    : { status: STATUS.INVALID_PHONE }
}

/**
 * First step: checks the email address and phone number, and sends a code to
 * the phone number when they match an account. When they do not match,
 * nothing is sent and the answer is not-matched.
 * @param {{ uid: string, email: string, phone: string } & MessageOptions} request
 * @returns {Promise<{ status: 'otp-issued' } | { status: 'locked-out', lockedUntil: string } | { status: 'invalid-phone' } | { status: 'not-matched' }>}
 */
export async function startRecovery({
  uid,
  email,
  phone,
  language,
  serviceName
}) {
  const typedPhone = toE164(phone)

  if (!typedPhone) {
    return { status: STATUS.INVALID_PHONE }
  }

  const typedEmail = email.trim().toLowerCase()
  const found = await accountsRepository.findByEmail(typedEmail)

  // Account phone numbers are stored in E.164, so an exact match is enough.
  // A test number can only be on a test account, so a test number entered
  // for a real account never matches.
  const account = found?.phone === typedPhone ? found : null

  if (!account) {
    // The user gets the same answer either way, so the form cannot be used to
    // find out whether an email address has an account. The reason is only
    // recorded for reporting.
    const reason = found
      ? IdentityRecoveryNotMatchedReason.PHONE_NOT_MATCHED
      : IdentityRecoveryNotMatchedReason.EMAIL_NOT_FOUND
    await auditRecoveryDetailsNotMatched(uid, typedEmail, typedPhone, reason)
    return { status: STATUS.NOT_MATCHED }
  }

  return issuePhoneCode(uid, typedPhone, account, { language, serviceName })
}

/**
 * Sends a new SMS code to the number from the first step.
 *
 * A record that has used all its attempts can be replaced, so the user can
 * ask for a new code from the expired code page.
 * @param {{ uid: string } & MessageOptions} request
 */
export async function resendPhoneCode({ uid, language, serviceName }) {
  const doc = await otpsRepository.findOne({
    uid,
    purpose: PURPOSE.RECOVERY_VERIFY_PHONE,
    verified: false
  })

  if (!doc) {
    return { status: STATUS.INVALID }
  }

  const account = await accountsRepository.findById(doc.accountId)

  // The phone number on the account may have changed, or the account may
  // have been deleted, since the first step
  if (account?.phone !== doc.target) {
    return { status: STATUS.INVALID }
  }

  return issuePhoneCode(uid, doc.target, account, { language, serviceName })
}

/**
 * Checks the SMS code. A match marks the record verified, and extends its
 * expiry so the user has time to give a new email address. The check and
 * the writes it makes commit together.
 * @param {{ uid: string, code: string }} request
 */
export function verifyRecoveryPhone({ uid, code }) {
  return runInTransaction(async (session) => {
    const checked = await checkCode(
      {
        uid,
        purpose: PURPOSE.RECOVERY_VERIFY_PHONE,
        verified: false,
        consumed: false
      },
      code,
      undefined,
      session
    )

    if (checked.status !== 'matched') {
      return { status: checked.status }
    }

    const verified = await otpsRepository.update(
      checked.claim,
      {
        verified: true,
        expireAt: new Date(Date.now() + OTP_TTL_SECONDS * 1000)
      },
      session
    )

    if (!verified) {
      return { status: STATUS.INVALID }
    }

    return { status: STATUS.VALID }
  })
}

/**
 * The account for the verified phone code of this interaction
 * @param {string} uid
 */
async function findVerifiedAccount(uid) {
  const phoneOtp = await otpsRepository.findOne({
    uid,
    purpose: PURPOSE.RECOVERY_VERIFY_PHONE,
    verified: true,
    consumed: false
  })

  if (!phoneOtp?.accountId) {
    return null
  }

  return accountsRepository.findById(phoneOtp.accountId)
}

/**
 * Sends a code to the new email address. Only allowed after the phone code
 * for this interaction is verified.
 * @param {{ uid: string, email: string } & MessageOptions} request
 * @returns {Promise<{ status: 'otp-issued' | 'invalid' | 'same-as-current' | 'already-in-use' } | { status: 'locked-out', lockedUntil: string }>}
 */
export async function requestRecoveryEmail({
  uid,
  email,
  language,
  serviceName
}) {
  const account = await findVerifiedAccount(uid)

  if (!account) {
    return { status: STATUS.INVALID }
  }

  const newEmail = email.trim().toLowerCase()

  if (newEmail === account.email) {
    return { status: STATUS.SAME_AS_CURRENT }
  }

  // Only reached after the code sent to the account's phone number was
  // entered, so this does not tell a stranger which addresses are in use
  if (await accountsRepository.findByEmail(newEmail)) {
    return { status: STATUS.ALREADY_IN_USE }
  }

  const result = await issueCode({
    uid,
    purpose: PURPOSE.RECOVERY_VERIFY_EMAIL,
    target: newEmail,
    transport: TRANSPORT.EMAIL,
    accountId: account._id,
    language,
    serviceName
  })

  if (result.status === STATUS.LOCKED_OUT) {
    return result
  }

  return { status: STATUS.OTP_ISSUED }
}

/**
 * Sends a new code to the new email address of this interaction
 * @param {{ uid: string } & MessageOptions} request
 */
export async function resendEmailCode({ uid, language, serviceName }) {
  const doc = await otpsRepository.findOne({
    uid,
    purpose: PURPOSE.RECOVERY_VERIFY_EMAIL,
    verified: false
  })

  if (!doc) {
    return { status: STATUS.INVALID }
  }

  return requestRecoveryEmail({
    uid,
    email: doc.target,
    language,
    serviceName
  })
}

/**
 * Checks the email code, changes the email address on the account and signs
 * the user in. The check and the change are one call, so a verified code
 * never waits for a separate step.
 *
 * Every other session of the account is ended, because whoever has access
 * to the previous email address may be signed in. The sessions that were
 * ended are returned so that forms-identity-ui can tell the clients.
 * @param {{ uid: string, code: string, language: string }} request
 * @returns {Promise<{ status: 'signed-in', accountId: string, endedSessions: EndedSession[] } | { status: 'invalid' | 'invalid-code-format' | 'invalid-code-consumed-or-expired' | 'same-as-current' | 'already-in-use' }>}
 */
export async function completeRecovery({ uid, code, language }) {
  const verifiedCode = await verifyRecoveryEmail(uid, code)

  if (verifiedCode.status !== STATUS.VALID) {
    return { status: verifiedCode.status }
  }

  const result = await applyEmailChange({
    uid,
    accountId: verifiedCode.accountId,
    phonePurpose: PURPOSE.RECOVERY_VERIFY_PHONE,
    emailPurpose: PURPOSE.RECOVERY_VERIFY_EMAIL,
    language,
    audit: async (change) => {
      await auditAccountRecovered(
        uid,
        change.accountId,
        change.phone,
        change.oldEmail,
        change.newEmail
      )
      await auditSignIn(change.accountId, change.newEmail, uid)
    }
  })

  if (result.status !== STATUS.VALID) {
    return { status: result.status }
  }

  setUserId(result.accountId)
  const endedSessions = await endOtherSessions(result.accountId)

  return {
    status: STATUS.SIGNED_IN,
    accountId: result.accountId,
    endedSessions
  }
}

/**
 * Checks the code sent to the new email address and marks the record
 * verified. The check and the writes it makes commit together.
 * @param {string} uid
 * @param {string} code
 * @returns {Promise<{ status: 'valid', accountId: string } | { status: 'invalid' | 'invalid-code-format' | 'invalid-code-consumed-or-expired' }>}
 */
function verifyRecoveryEmail(uid, code) {
  return runInTransaction(async (session) => {
    const checked = await checkCode(
      {
        uid,
        purpose: PURPOSE.RECOVERY_VERIFY_EMAIL,
        verified: false,
        consumed: false
      },
      code,
      undefined,
      session
    )

    if (checked.status !== 'matched') {
      return { status: checked.status }
    }

    const accountId = checked.doc.accountId

    if (!accountId) {
      return { status: STATUS.INVALID }
    }

    const verified = await otpsRepository.update(
      checked.claim,
      { verified: true },
      session
    )

    if (!verified) {
      return { status: STATUS.INVALID }
    }

    return { status: STATUS.VALID, accountId }
  })
}

/**
 * Ends the account's sessions. The email address is already changed when
 * this runs, so a failure is logged rather than thrown: the user must still
 * be signed in with the new address.
 * @param {string} accountId
 * @returns {Promise<EndedSession[]>}
 */
async function endOtherSessions(accountId) {
  try {
    return await endAccountSessions(accountId)
  } catch (err) {
    logger.error(
      err,
      '[accountRecovered] failed to end the other sessions of the account'
    )
    return []
  }
}

/**
 * @import { WithId } from 'mongodb'
 * @import { AccountDocument } from '~/src/repositories/accounts-repository.js'
 * @import { EndedSession } from '~/src/repositories/oidc-repository.js'
 */
