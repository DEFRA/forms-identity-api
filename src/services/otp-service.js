import { setUserId } from '@defra/forms-common'
import Boom from '@hapi/boom'
import argon2 from 'argon2'

import { config } from '~/src/config/index.js'
import { CY, PURPOSE, STATUS, TRANSPORT } from '~/src/constants.js'
import { getActionContextForPurpose } from '~/src/helpers/language-helper.js'
import { getTransportType } from '~/src/helpers/transport-helper.js'
import {
  auditOtpIssued,
  auditOtpLockout,
  auditSignIn
} from '~/src/lib/audit.js'
import { sendEmail, sendSms } from '~/src/lib/notify.js'
import { runInTransaction } from '~/src/lib/transaction.js'
import {
  publishIncorrectCodeEnteredEvent,
  publishIncorrectCodeLockoutEvent
} from '~/src/messaging/publish.js'
import { codeSchema, generateCode } from '~/src/otp-code.js'
import * as accountsRepository from '~/src/repositories/accounts-repository.js'
import * as otpLockoutsRepository from '~/src/repositories/otp-lockouts-repository.js'
import * as otpsRepository from '~/src/repositories/otps-repository.js'
import { isTestAddress, keepTestOtp } from '~/src/services/test-otp-service.js'

const OTP_TTL_SECONDS = config.get('otp.ttlSeconds')
const OTP_MAX_ATTEMPTS = config.get('otp.maxAttempts')
const OTP_EXPIRY_MINUTES = Math.round(OTP_TTL_SECONDS / 60)
const OTP_NOTIFY_ENGLISH_TEMPLATE_ID = config.get(
  'otp.notify.englishTemplateId'
)
const OTP_NOTIFY_WELSH_TEMPLATE_ID = config.get('otp.notify.welshTemplateId')
const OTP_NOTIFY_SMS_ENGLISH_TEMPLATE_ID = config.get(
  'otp.notify.smsEnglishTemplateId'
)
const OTP_NOTIFY_SMS_WELSH_TEMPLATE_ID = config.get(
  'otp.notify.smsWelshTemplateId'
)
const LOCKOUT_MAX_REQUESTS = config.get('otp.lockout.maxRequests')
const LOCKOUT_WINDOW_MS = config.get('otp.lockout.windowSeconds') * 1000
const LOCKOUT_MS = config.get('otp.lockout.durationSeconds') * 1000

/** The status checkCode returns for a code that matches the record */
export const MATCHED = 'matched'

/**
 * argon2id cost for a code hash, at the OWASP minimum. A code is random,
 * short-lived and has an attempt limit, so this cost is sufficient. Uses
 * about 1/5 of the work of the library default, as of argon2 v0.45.1.
 * @see https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#argon2id
 * @type {HashOptions}
 */
const CODE_HASH_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1
}

/**
 * @typedef {{ codeHash: string, uid: string, purpose: PurposeType, verified: boolean, consumed: boolean, accountId?: string }} ClaimType
 * @typedef {{ uid: string, purpose: PurposeType, verified: boolean, consumed: boolean, accountId?: string }} OtpFilter
 */

/**
 * @typedef {object} MessageOptions
 * @property {string} language - the language for the messages
 * @property {string} [serviceName] - the name of the form, for the messages
 */

// Every OTP operation filters on {uid, purpose, and possibly accountId} — never uid alone — so codes
// are isolated per interaction and per purpose.

/**
 * Determine if the phone registered to the account should be used (as opposed to any phone number passed in)
 * @param {PurposeType} purpose
 */
function usePhoneFromAccount(purpose) {
  return purpose === PURPOSE.ACCOUNT_CHANGE_EMAIL_VERIFY_PHONE
}

/**
 * Determine if the email registered to the account should be used (as opposed to any email address passed in)
 * @param {PurposeType} purpose
 */
function useEmailFromAccount(purpose) {
  return (
    purpose === PURPOSE.ACCOUNT_CHANGE_PHONE_VERIFY_EMAIL ||
    purpose === PURPOSE.ACCOUNT_DELETE_ACCOUNT_VERIFY_EMAIL
  )
}

/**
 * Lookup account
 * @param { string | undefined } accountId
 */
async function getAccountWithGuard(accountId) {
  const account = accountId
    ? await accountsRepository.findById(accountId)
    : undefined
  if (!account) {
    throw Boom.badRequest()
  }
  return account
}

/**
 * Issues a 6-digit code, stores only its argon2 hash keyed by
 * {uid, purpose} (upsert = resend semantics: one live code per authority
 * per interaction) and delivers the plaintext via Notify. A code that goes
 * by email to a test address is kept for the test to read (see
 * test-otp-service.js). The transport is set by the purpose.
 * @param {string} uid
 * @param { string | undefined } email - not used if sending by SMS
 * @param {PurposeType} purpose
 * @param {MessageOptions & { accountId?: string }} options - additional options
 * Options:
 * serviceName - name of the service sending the OTP
 * language - language for the OTP message
 * accountId - id of account if email address not passed in
 */
export async function requestOtp(uid, email, purpose, options) {
  let target = email?.toLowerCase()
  const { serviceName, language, accountId } = options

  /** @type {WithId<AccountDocument> | undefined} */
  let account

  if (purpose !== PURPOSE.SIGNIN_VERIFY_EMAIL) {
    // Verify account exists
    account = await getAccountWithGuard(accountId)

    if (usePhoneFromAccount(purpose)) {
      // Get phone from account - ignore anything passed in
      target = account.phone
    }

    if (useEmailFromAccount(purpose)) {
      // Get email from account - ignore anything passed in
      target = account.email
    }
  }

  if (!target) {
    throw Boom.badRequest()
  }

  const result = await issueCode(
    { uid, purpose, target, account },
    { language, serviceName }
  )

  if (result.status === STATUS.LOCKED_OUT) {
    return result
  }

  return { status: STATUS.OTP_ISSUED }
}

/**
 * Issues a code for {uid, purpose}: counts the request against the target,
 * stores only the argon2 hash (upsert = resend semantics: one live code per
 * authority per interaction) and delivers the plain code. The transport is
 * set by the purpose.
 *
 * Delivery:
 * - by email, a code for a test address is kept for the test to read
 *   instead of being sent (see test-otp-service.js)
 * - by SMS, a code for a test account (one whose email address is a test
 *   address) is kept under the account's email address instead of being
 *   sent
 * @param {object} request
 * @param {string} request.uid
 * @param {PurposeType} request.purpose
 * @param {string} request.target - lowercased email, or E.164 phone number
 * @param {WithId<AccountDocument>} [request.account] - the account the code
 * is for: its id is stored on the record, and its email address is audited
 * for an SMS code. Absent for sign-in.
 * @param {MessageOptions} messageOptions
 * @returns {Promise<{ status: 'locked-out', lockedUntil: string } | { status: 'otp-issued' }>}
 */
export async function issueCode(
  { uid, purpose, target, account },
  { language, serviceName }
) {
  const accountId = account?._id
  const claim = await claimOtpRequest(uid, purpose, target)

  if (claim.lockedUntil) {
    return {
      status: STATUS.LOCKED_OUT,
      lockedUntil: claim.lockedUntil.toISOString()
    }
  }

  const { requests } = claim

  const code = generateCode()
  const codeHash = await argon2.hash(code, CODE_HASH_OPTIONS)
  const expireAt = new Date(Date.now() + OTP_TTL_SECONDS * 1000)

  await otpsRepository.upsert(
    { uid, purpose },
    {
      target,
      accountId,
      codeHash,
      expireAt,
      attempts: 0,
      verified: false,
      consumed: false
    }
  )

  if (getTransportType(purpose) === TRANSPORT.EMAIL) {
    if (isTestAddress(target)) {
      // A test address has no mailbox
      await keepTestOtp(target, purpose, code, expireAt)
    } else {
      await sendOtpEmail(target, code, purpose, language, serviceName)
    }
    auditOtpIssued({
      uid,
      purpose,
      email: target,
      accountId,
      requestCount: requests
    })
  } else {
    const accountEmail = account?.email ?? ''
    if (isTestAddress(accountEmail)) {
      // A test account's number is an Ofcom test number, so no phone exists
      await keepTestOtp(accountEmail, purpose, code, expireAt)
    } else {
      await sendOtpSms(target, code, purpose, language, serviceName)
    }
    auditOtpIssued({
      uid,
      purpose,
      email: accountEmail,
      phone: target,
      accountId,
      requestCount: requests
    })
  }

  return { status: STATUS.OTP_ISSUED }
}

/**
 * Counts this request against the address's rolling window and reports when
 * the address may next ask for a code, or null when this request is allowed.
 *
 * The counter is keyed on the address alone, not on the interaction, so
 * starting a fresh interaction for every request does not buy a fresh count.
 * @param {string} uid
 * @param {PurposeType} purpose - the purpose for which the OTP is requested
 * @param {string} target - lowercased email, or E.164 phone number
 * @returns {Promise<ClaimResult>} when the lockout lifts if the address is
 * locked out, otherwise the number of requests counted in the current window
 * for the OtpIssued audit record
 */
async function claimOtpRequest(uid, purpose, target) {
  const attempt = () =>
    runInTransaction((session) =>
      claimOtpRequestInTransaction(uid, purpose, target, session)
    )

  try {
    return await attempt()
  } catch (err) {
    // Concurrent first requests can race to insert the unique target.
    if (!otpLockoutsRepository.isDuplicateKeyError(err)) {
      throw err
    }
    return attempt()
  }
}

/**
 * @param {string} uid
 * @param {PurposeType} purpose
 * @param {string} target
 * @param {ClientSession} session
 * @returns {Promise<ClaimResult>}
 */
async function claimOtpRequestInTransaction(uid, purpose, target, session) {
  const now = new Date()
  const key = { target }
  const existing = await otpLockoutsRepository.findOne(key, session)

  // The address is locked. Refuse the request and leave the record as it
  // is, so that requests during a lockout keep the same unlock time
  if (existing?.lockedUntil && existing.lockedUntil.getTime() > now.getTime()) {
    return { lockedUntil: existing.lockedUntil }
  }

  if (existing && hasWindowElapsed(existing, now)) {
    // The record is from a window or a lockout that has ended. Start a new
    // window: set the count to zero and clear the old lock. Without this
    // step, the old count stays and this request is refused.
    //
    // The filter includes the windowStartedAt value that was read, so that
    // only one of several concurrent requests does the reset. The others
    // match nothing and their counts are added to the new window.
    await otpLockoutsRepository.update(
      { ...key, windowStartedAt: existing.windowStartedAt },
      { windowStartedAt: now, requests: 0, lockedUntil: null },
      session
    )
  }

  // Count this request. The first request for an address creates the
  // record. Each request moves expireAt forward, so that Mongo deletes the
  // record only after the window and a possible lockout have both ended.
  const counter = await otpLockoutsRepository.incrementRequests(
    key,
    { expireAt: new Date(now.getTime() + LOCKOUT_WINDOW_MS + LOCKOUT_MS) },
    { windowStartedAt: now, lockedUntil: null },
    session
  )

  if (counter.requests <= LOCKOUT_MAX_REQUESTS) {
    // The count is in the limit: permit the request.
    return { lockedUntil: null, requests: counter.requests }
  }

  // The count is above the limit: lock the address. The filter matches
  // only a record that has no lock, so that one of several concurrent
  // requests sets the lock and writes the audit record. The others are
  // refused with no second audit record.
  const lockedUntil = new Date(now.getTime() + LOCKOUT_MS)

  const locked = await otpLockoutsRepository.update(
    { ...key, lockedUntil: null },
    { lockedUntil },
    session
  )

  if (locked) {
    await auditOtpLockout(uid, purpose, target, lockedUntil)
  }

  return { lockedUntil }
}

/**
 * Whether the counter that was just read belongs to a window that is over,
 * so this request starts a new count.
 *
 * A lockout ends its own window: once it lifts the address gets a clean
 * count, otherwise the requests that caused it would lock it again at once.
 *
 * Mongo TTL is lazy and isn't evaluated in real time, so the window is
 * checked in-app rather than trusted to have been swept away.
 * @param {OtpLockoutDocument} counter
 * @param {Date} now
 */
function hasWindowElapsed(counter, now) {
  if (counter.lockedUntil) {
    return counter.lockedUntil.getTime() <= now.getTime()
  }

  return counter.windowStartedAt.getTime() + LOCKOUT_WINDOW_MS <= now.getTime()
}

/**
 * Puts the code request count for an address back to zero, so the next
 * sign-in starts with a full budget.
 *
 * A completed sign-in proves the codes were reaching the person who owns the
 * address, so the count they ran up getting in should not follow them into
 * their next sign-in.
 * @param {string} target - lowercased email
 * @param {ClientSession} [session]
 */
export function clearRequestCount(target, session) {
  return otpLockoutsRepository.clear({ target }, session)
}

/**
 * Sends a security code by email through Notify. The template must contain:
 *   ((code))           -> the 6-digit one-time code
 *   ((expiry_minutes)) -> derived from otp.ttlSeconds so the email can never
 *                         drift from the configured TTL
 *   ((action))           -> the action the OTP is for (already translated into the target language)
 * and may contain:
 *   ((service_phrase))      -> the name of the service the sign in is for (with a possible prefixed word), or empty
 * Both form keys are always sent, so a template that uses them never fails
 * for a sign in that names no form.
 * @param {string} email
 * @param {string} code
 * @param {PurposeType} purpose - the purpose the OTP is for
 * @param {string} language - the language preference for the OTP message
 * @param {string} [serviceName] - optional service name for the OTP message
 */
function sendOtpEmail(email, code, purpose, language, serviceName) {
  const templateId =
    language === CY
      ? OTP_NOTIFY_WELSH_TEMPLATE_ID
      : OTP_NOTIFY_ENGLISH_TEMPLATE_ID

  const { action, forText } = getActionContextForPurpose(purpose, language)
  return sendEmail(templateId, email, {
    code,
    expiry_minutes: OTP_EXPIRY_MINUTES,
    service_phrase: serviceName ? `${forText} '${serviceName}'` : '',
    action
  })
}

/**
 * Sends a security code by SMS through Notify. The template must contain:
 *   ((code))           -> the 6-digit one-time code
 *   ((expiry_minutes)) -> derived from otp.ttlSeconds so the email can never
 *                         drift from the configured TTL
 * and may contain:
 *   ((service_phrase))      -> the name of the service the sign in is for (with a possible prefixed word), or empty
 * @param {string} phoneNumber
 * @param {string} code
 * @param {PurposeType} purpose - the action the OTP is for
 * @param {string} language - the language preference for the OTP message
 * @param {string} [serviceName] - optional service name for the OTP message
 */
function sendOtpSms(phoneNumber, code, purpose, language, serviceName) {
  const templateId =
    language === CY
      ? OTP_NOTIFY_SMS_WELSH_TEMPLATE_ID
      : OTP_NOTIFY_SMS_ENGLISH_TEMPLATE_ID

  const { action, forText } = getActionContextForPurpose(purpose, language)
  return sendSms(templateId, phoneNumber, {
    code,
    expiry_minutes: OTP_EXPIRY_MINUTES,
    service_phrase: serviceName ? `${forText} '${serviceName}'` : '',
    action
  })
}

/**
 * Verifies a submitted code against the stored record for this interaction.
 * The email comes from that record rather than the request, so a code can only
 * ever sign in the address it was issued to. The filter requires an unverified
 * record, so each code verifies at most once.
 * @param {string} uid
 * @param {string} code
 * @param {PurposeType} purpose
 * @param {string} [id] - account id
 * @returns {Promise<VerifyResult>}
 */
export async function verifyOtp(uid, code, purpose, id) {
  // A code that fails the shape schema cannot be a real code: turn it away as
  // invalid before any lookup, and without spending a guess.
  if (codeSchema.validate(code).error) {
    return { status: STATUS.INVALID_CODE_FORMAT }
  }

  return runInTransaction((session) =>
    verifyOtpInTransaction(uid, code, purpose, id, session)
  )
}

/**
 * @param {string} uid
 * @param {string} code
 * @param {PurposeType} purpose
 * @param {string | undefined} id
 * @param {ClientSession} session
 * @returns {Promise<VerifyResult>}
 */
async function verifyOtpInTransaction(uid, code, purpose, id, session) {
  /** @type {OtpFilter} */
  const filter = {
    uid,
    purpose,
    verified: false,
    consumed: false
  }
  if (purpose !== PURPOSE.SIGNIN_VERIFY_EMAIL) {
    filter.accountId = id
  }

  const checked = await checkCode(filter, code, id, session)

  if (checked.status !== MATCHED) {
    return checked
  }

  const { doc, claim } = checked

  /** @type {VerifyResult} */
  const failResult = { status: STATUS.INVALID }

  const account = doc.accountId
    ? await accountsRepository.findById(doc.accountId, session)
    : await accountsRepository.findByEmail(doc.target, session)

  if (account) {
    return handleWhenAccountExists(
      account,
      uid,
      purpose,
      claim,
      failResult,
      session
    )
  }

  const verified = await otpsRepository.update(
    claim,
    { verified: true },
    session
  )

  if (!verified) {
    return failResult
  }

  return { status: STATUS.PHONE_REQUIRED }
}

/**
 * Checks a submitted code against the one record that matches the filter.
 * A wrong code spends an attempt, and the last attempt uses up the record.
 *
 * The result for a match includes the claim: the filter pinned to the hash
 * that was read. Every write the caller makes with it lands only on that
 * version of the record — a concurrent resend replaces the hash, and a stale
 * guess or superseded code must never spend (or burn) the fresh code.
 *
 * Run it in a transaction and pass the session, so that the attempt spent,
 * the record used up and the audit message for them commit together.
 * @param {OtpFilter} filter - must include uid, purpose, verified: false and consumed: false
 * @param {string} code
 * @param {string | undefined} accountId - the account for the incorrect-code audit messages
 * @param {ClientSession} session
 * @returns {Promise<{ status: 'invalid' } | { status: 'invalid-code-format' } | { status: 'invalid-code-consumed-or-expired' } | { status: 'matched', doc: OtpDocument, claim: OtpFilter & { codeHash: string } }>}
 */
export async function checkCode(filter, code, accountId, session) {
  // A code that fails the shape schema cannot be a real code: turn it away as
  // invalid before any lookup, and without spending a guess.
  if (codeSchema.validate(code).error) {
    return { status: STATUS.INVALID_CODE_FORMAT }
  }

  const doc = await otpsRepository.findOne(filter, session)

  if (!doc || !isGuessable(doc)) {
    return { status: STATUS.INVALID_CODE_CONSUMED_OR_EXPIRED }
  }

  const claim = { ...filter, codeHash: doc.codeHash }

  const ok = await argon2.verify(doc.codeHash, code)

  if (ok) {
    return { status: MATCHED, doc, claim }
  }

  const { consumed, target } = await spendAttempt(claim, session)

  if (consumed) {
    await publishIncorrectCodeLockoutEvent(
      filter.uid,
      filter.purpose,
      accountId,
      target
    )
    return { status: STATUS.INVALID_CODE_CONSUMED_OR_EXPIRED }
  }

  await publishIncorrectCodeEnteredEvent(
    filter.uid,
    filter.purpose,
    accountId,
    target
  )

  return { status: STATUS.INVALID }
}

/**
 * @param {WithId<accountsRepository.AccountDocument>} account
 * @param {string} uid
 * @param {PurposeType} purpose
 * @param {ClaimType} claim
 * @param {VerifyResult} failResult
 * @param {ClientSession} session
 */
async function handleWhenAccountExists(
  account,
  uid,
  purpose,
  claim,
  failResult,
  session
) {
  if (purpose === PURPOSE.SIGNIN_VERIFY_EMAIL) {
    // A successful sign-in shows that the user owns the address, so set the
    // OTP request count back to zero. The next sign-in then starts with the
    // full number of requests.
    const consumed = await otpsRepository.update(
      claim,
      { consumed: true },
      session
    )

    if (!consumed) {
      return failResult // concurrently spent or superseded by a resend
    }

    await clearRequestCount(account.email, session)
    setUserId(account._id)
    await auditSignIn(account._id, account.email, uid)
    return { status: STATUS.SIGNED_IN, accountId: account._id }
  }

  // Either of:
  // - PURPOSE.ACCOUNT_CHANGE_EMAIL_VERIFY_EMAIL
  // - PURPOSE.ACCOUNT_CHANGE_EMAIL_VERIFY_PHONE
  // - PURPOSE.ACCOUNT_CHANGE_PHONE_VERIFY_EMAIL
  const verifiedOtp = await otpsRepository.update(
    claim,
    {
      verified: true,
      expireAt: new Date(Date.now() + OTP_TTL_SECONDS * 1000)
    },
    session
  )

  if (!verifiedOtp) {
    return failResult
  }

  return { status: STATUS.VALID }
}

/**
 * Whether a record that was just read is still open to a guess.
 *
 * Mongo TTL is lazy and isn't evaluated in real time. Double check the
 * expiry in-app in case it hasn't been dropped yet - this is security
 * related, we need to be sure.
 *
 * Likewise the attempt budget. The count is the authority even if a record
 * has reached the limit without being marked consumed.
 * @param {OtpDocument} doc
 */
function isGuessable(doc) {
  const isExpired = doc.expireAt.getTime() < Date.now()
  const isSpent = doc.attempts >= OTP_MAX_ATTEMPTS

  return !isExpired && !isSpent
}

/**
 * Spends one attempt against the exact record version that was read. Hitting
 * the budget marks the record used. Both writes use the same transaction.
 * @param {Filter<OtpDocument>} claim
 * @param {ClientSession} session
 */
async function spendAttempt(claim, session) {
  const updated = await otpsRepository.incrementAttempts(claim, session)
  const attempts = updated?.attempts ?? 0
  let consumed = false

  if (attempts >= OTP_MAX_ATTEMPTS) {
    consumed = await otpsRepository.update(claim, { consumed: true }, session)
  }

  return { consumed, target: updated?.target }
}

/**
 * Information about the OTP including:
 * - the target (email or phone number) a sign-in code was sent to — display data for the
 * check-your-email/check-your-phone page, read from the stored record (the source of truth
 * verification also uses)
 * - consumed (or not)
 * - verified (or not)
 * @param {string} uid
 * @param {PurposeType} purpose
 * @throws {Boom.Boom} notFound when no code has been requested for the interaction
 */
export async function findOtp(uid, purpose) {
  const doc = await otpsRepository.findOne({
    uid,
    purpose
  })

  if (!doc) {
    throw Boom.notFound(`No code for this interaction of purpose ${purpose}`)
  }

  return {
    target: doc.target,
    verified: doc.verified,
    consumed: doc.consumed
  }
}

/**
 * @import { ClientSession, Filter, WithId } from 'mongodb'
 * @import { HashOptions } from 'argon2'
 * @import { OtpDocument } from '~/src/repositories/otps-repository.js'
 * @import { OtpLockoutDocument } from '~/src/repositories/otp-lockouts-repository.js'
 * @import { PurposeType } from '~/src/constants.js'
 * @import { AccountDocument } from '~/src/repositories/accounts-repository.js'
 * @typedef {{ status: 'invalid' } | { status: 'invalid-code-format' } | { status: 'invalid-code-consumed-or-expired' } | { status: 'phone-required' } | { status: 'signed-in', accountId: string } | { status: 'valid' }} VerifyResult
 * @typedef {{ status: 'invalid' } | { status: 'invalid-phone' } | { status: 'signed-in', accountId: string }} CompleteResult
 * @typedef {{ lockedUntil: Date } | { lockedUntil: null, requests: number }} ClaimResult
 */
