import crypto from 'node:crypto'

// @ts-expect-error - no types available for '@defra/cdp-auditing'
import { audit } from '@defra/cdp-auditing'
import {
  AuditEventMessageType,
  IdentityRecoveryNotMatchedReason
} from '@defra/forms-model'
import { StatusCodes } from 'http-status-codes'

import { PURPOSE } from '~/src/constants.js'
import {
  getEmailChangedNewAddressContent,
  getEmailChangedPreviousAddressContent
} from '~/src/helpers/notice-content.js'
import { sendEmail, sendSms } from '~/src/lib/notify.js'
import { publishEvent } from '~/src/messaging/publish-base.js'
import {
  ACCOUNTS_COLLECTION_NAME,
  OTPS_COLLECTION_NAME,
  OTP_LOCKOUTS_COLLECTION_NAME,
  TEST_OTPS_COLLECTION_NAME,
  db
} from '~/src/mongo.js'
import { setupSigninFlow } from '~/test/helpers/signin-flow.js'

jest.mock('~/src/lib/notify.js', () => ({
  sendEmail: jest.fn(),
  sendSms: jest.fn()
}))
jest.mock('~/src/messaging/publish-base.js')
jest.mock('@defra/cdp-auditing')

const { inject, injectWithoutToken } = setupSigninFlow()

const ACCOUNT_ID = 'acc-recovery'
const OLD_EMAIL = 'citizen@example.com'
const NEW_EMAIL = 'new-citizen@example.com'
const PHONE = '07911 123456'
const PHONE_E164 = '+447911123456'

/** Inserts an active account to recover */
async function insertAccount(fields = {}) {
  await db.collection(ACCOUNTS_COLLECTION_NAME).insertOne({
    _id: /** @type {never} */ (ACCOUNT_ID),
    email: OLD_EMAIL,
    phone: PHONE_E164,
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...fields
  })
}

/**
 * Posts to a recovery route and returns the parsed result
 * @param {string} path
 * @param {object} payload
 */
async function post(path, payload) {
  const res = await inject({ method: 'POST', url: path, payload })
  expect(res.statusCode).toBe(StatusCodes.OK)
  return JSON.parse(res.payload)
}

/** The code from the most recent SMS */
function lastSmsCode() {
  return String(jest.mocked(sendSms).mock.calls.at(-1)?.[2].code)
}

/** The code from the most recent email */
function lastEmailCode() {
  return String(jest.mocked(sendEmail).mock.calls.at(-1)?.[2].code)
}

describe('account recovery', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('recovers an account end to end and signs the user in', async () => {
    await insertAccount()
    // a session signed in elsewhere, for example by whoever has access to
    // the previous email address
    await db.collection('session').insertOne({
      _id: /** @type {never} */ ('session-other'),
      payload: {
        uid: 'uid-other',
        accountId: ACCOUNT_ID,
        authorizations: { 'forms-runner': { sid: 'sid-other', grantId: 'g-1' } }
      }
    })
    const uid = 'uid-recover'

    expect(
      await post('/recovery/start', {
        uid,
        email: 'Citizen@Example.com',
        phone: PHONE,
        serviceName: 'Apply for a licence'
      })
    ).toEqual({ status: 'otp-issued' })

    expect(sendSms).toHaveBeenCalledWith(
      process.env.NOTIFY_OTP_SMS_ENGLISH_TEMPLATE_ID,
      PHONE_E164,
      expect.objectContaining({
        service_phrase: "for 'Apply for a licence'",
        action: 'change your email address'
      })
    )

    const shown = await inject({
      method: 'GET',
      url: `/otp/${uid}/${PURPOSE.RECOVERY_VERIFY_PHONE}`
    })
    expect(JSON.parse(shown.payload)).toEqual({
      target: PHONE_E164,
      verified: false,
      consumed: false
    })

    expect(
      await post('/recovery/phone/verify', { uid, code: lastSmsCode() })
    ).toEqual({ status: 'valid' })

    expect(await post('/recovery/email', { uid, email: NEW_EMAIL })).toEqual({
      status: 'otp-issued'
    })

    expect(
      await post('/recovery/complete', { uid, code: lastEmailCode() })
    ).toEqual({
      status: 'signed-in',
      accountId: ACCOUNT_ID,
      endedSessions: [{ clientId: 'forms-runner', sid: 'sid-other' }]
    })

    // the session signed in elsewhere is ended
    expect(
      await db.collection('session').countDocuments({
        'payload.accountId': ACCOUNT_ID
      })
    ).toBe(0)

    // the new and previous addresses are told of the change
    expect(sendEmail).toHaveBeenCalledWith(
      process.env.NOTIFY_EMAIL_CHANGED_ENGLISH_TEMPLATE_ID,
      NEW_EMAIL,
      getEmailChangedNewAddressContent('en-GB')
    )
    expect(sendEmail).toHaveBeenCalledWith(
      process.env.NOTIFY_EMAIL_CHANGED_ENGLISH_TEMPLATE_ID,
      OLD_EMAIL,
      getEmailChangedPreviousAddressContent('en-GB')
    )

    const account = await db
      .collection(ACCOUNTS_COLLECTION_NAME)
      .findOne({ _id: /** @type {never} */ (ACCOUNT_ID) })
    expect(account?.email).toBe(NEW_EMAIL)

    const records = await db
      .collection(OTPS_COLLECTION_NAME)
      .find({ uid })
      .toArray()
    expect(records.every((record) => record.consumed)).toBe(true)

    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'AccountRecovered',
        accountId: ACCOUNT_ID,
        phone: PHONE_E164,
        oldEmail: OLD_EMAIL,
        newEmail: NEW_EMAIL
      })
    )
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'OtpIssued',
        uid,
        purpose: PURPOSE.RECOVERY_VERIFY_PHONE,
        accountId: ACCOUNT_ID,
        email: OLD_EMAIL,
        phone: PHONE_E164,
        requestCount: '1'
      })
    )
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'OtpIssued',
        uid,
        purpose: PURPOSE.RECOVERY_VERIFY_EMAIL,
        accountId: ACCOUNT_ID,
        email: NEW_EMAIL,
        requestCount: '1'
      })
    )
  })

  it('answers not-matched and sends nothing when the details do not match', async () => {
    await insertAccount()
    const uid = 'uid-mismatch'

    expect(
      await post('/recovery/start', {
        uid,
        email: OLD_EMAIL,
        phone: '07911 123457'
      })
    ).toEqual({ status: 'not-matched' })
    expect(sendSms).not.toHaveBeenCalled()

    // No code record is stored, so the later steps cannot be reached
    expect(
      await db
        .collection(OTPS_COLLECTION_NAME)
        .countDocuments({ uid, purpose: PURPOSE.RECOVERY_VERIFY_PHONE })
    ).toBe(0)
    expect(await post('/recovery/phone/resend', { uid })).toEqual({
      status: 'invalid'
    })
    expect(sendSms).not.toHaveBeenCalled()

    expect(audit).not.toHaveBeenCalledWith(
      expect.objectContaining({ event: 'OtpIssued' })
    )
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'RecoveryDetailsNotMatched',
        email: OLD_EMAIL,
        phone: '+447911123457',
        reason: IdentityRecoveryNotMatchedReason.PHONE_NOT_MATCHED
      })
    )
    expect(publishEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: AuditEventMessageType.IDENTITY_RECOVERY_DETAILS_NOT_MATCHED,
        data: {
          uid,
          reason: IdentityRecoveryNotMatchedReason.PHONE_NOT_MATCHED
        }
      })
    )
  })

  it('treats an unknown email address as a mismatch', async () => {
    expect(
      await post('/recovery/start', {
        uid: 'uid-unknown',
        email: 'nobody@example.com',
        phone: PHONE
      })
    ).toEqual({ status: 'not-matched' })
    expect(sendSms).not.toHaveBeenCalled()
    expect(publishEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: AuditEventMessageType.IDENTITY_RECOVERY_DETAILS_NOT_MATCHED,
        data: {
          uid: 'uid-unknown',
          reason: IdentityRecoveryNotMatchedReason.EMAIL_NOT_FOUND
        }
      })
    )
  })

  it('treats a deleted account as a mismatch', async () => {
    await insertAccount({ status: 'deleted' })

    expect(
      await post('/recovery/start', {
        uid: 'uid-deleted',
        email: OLD_EMAIL,
        phone: PHONE
      })
    ).toEqual({ status: 'not-matched' })
    expect(sendSms).not.toHaveBeenCalled()
  })

  it('shortens a long form name instead of refusing the request', async () => {
    await insertAccount()

    expect(
      await post('/recovery/start', {
        uid: 'uid-long-name',
        email: OLD_EMAIL,
        phone: PHONE,
        serviceName: 'x'.repeat(200)
      })
    ).toEqual({ status: 'otp-issued' })

    expect(sendSms).toHaveBeenCalledWith(
      expect.any(String),
      PHONE_E164,
      expect.objectContaining({
        service_phrase: `for '${'x'.repeat(150)}'`
      })
    )
  })

  it('reports a phone number that is not a mobile number', async () => {
    expect(
      await post('/recovery/start', {
        uid: 'uid-landline',
        email: OLD_EMAIL,
        phone: '020 7946 0000'
      })
    ).toEqual({ status: 'invalid-phone' })
  })

  describe('phone number check', () => {
    it.each([
      [PHONE, 'valid'],
      ['020 7946 0000', 'invalid-phone']
    ])('answers %p with %s and writes nothing', async (phone, status) => {
      expect(await post('/recovery/phone/check', { phone })).toEqual({
        status
      })

      expect(sendSms).not.toHaveBeenCalled()
      expect(await db.collection(OTPS_COLLECTION_NAME).countDocuments()).toBe(0)
      expect(
        await db.collection(OTP_LOCKOUTS_COLLECTION_NAME).countDocuments()
      ).toBe(0)
    })

    it('refuses an empty payload', async () => {
      const res = await inject({
        method: 'POST',
        url: '/recovery/phone/check',
        payload: {}
      })

      expect(res.statusCode).toBe(StatusCodes.BAD_REQUEST)
    })

    it('refuses a caller with no token', async () => {
      const res = await injectWithoutToken({
        method: 'POST',
        url: '/recovery/phone/check',
        payload: { phone: PHONE }
      })

      expect(res.statusCode).toBe(StatusCodes.UNAUTHORIZED)
    })
  })

  it('refuses a new email address before the phone code is verified', async () => {
    await insertAccount()
    const uid = 'uid-out-of-order'

    await post('/recovery/start', { uid, email: OLD_EMAIL, phone: PHONE })

    expect(await post('/recovery/email', { uid, email: NEW_EMAIL })).toEqual({
      status: 'invalid'
    })
    expect(await post('/recovery/complete', { uid, code: '123456' })).toEqual({
      status: 'invalid-code-consumed-or-expired'
    })
  })

  it('refuses a new email address that is the current one or is in use', async () => {
    await insertAccount()
    await db.collection(ACCOUNTS_COLLECTION_NAME).insertOne({
      _id: /** @type {never} */ ('acc-other'),
      email: 'taken@example.com',
      phone: '+447911000000',
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date()
    })
    const uid = 'uid-new-email-errors'

    await post('/recovery/start', { uid, email: OLD_EMAIL, phone: PHONE })
    await post('/recovery/phone/verify', { uid, code: lastSmsCode() })

    expect(await post('/recovery/email', { uid, email: OLD_EMAIL })).toEqual({
      status: 'same-as-current'
    })
    expect(
      await post('/recovery/email', { uid, email: 'taken@example.com' })
    ).toEqual({ status: 'already-in-use' })
  })

  it('replaces the email code when it is sent again', async () => {
    await insertAccount()
    const uid = 'uid-email-resend'

    await post('/recovery/start', { uid, email: OLD_EMAIL, phone: PHONE })
    await post('/recovery/phone/verify', { uid, code: lastSmsCode() })

    // Two different codes, so the test shows the first one no longer works
    const randomInt = jest
      .spyOn(crypto, 'randomInt')
      .mockReturnValueOnce(/** @type {never} */ (111111))
      .mockReturnValueOnce(/** @type {never} */ (222222))
    await post('/recovery/email', { uid, email: NEW_EMAIL })
    const firstCode = lastEmailCode()

    expect(await post('/recovery/email/resend', { uid })).toEqual({
      status: 'otp-issued'
    })
    const secondCode = lastEmailCode()
    randomInt.mockRestore()

    expect(firstCode).toBe('111111')
    expect(secondCode).toBe('222222')
    expect(await post('/recovery/complete', { uid, code: firstCode })).toEqual({
      status: 'invalid'
    })
    expect(await post('/recovery/complete', { uid, code: secondCode })).toEqual(
      { status: 'signed-in', accountId: ACCOUNT_ID, endedSessions: [] }
    )
  })

  it('keeps the SMS code of a test account for the tests to read', async () => {
    const testEmail = 'recovery@example.forms.defra.gov.uk'
    await insertAccount({ email: testEmail, phone: '+447700900123' })

    expect(
      await post('/recovery/start', {
        uid: 'uid-test-account',
        email: testEmail,
        phone: '07700 900123'
      })
    ).toEqual({ status: 'otp-issued' })

    expect(sendSms).not.toHaveBeenCalled()
    const kept = await db
      .collection(TEST_OTPS_COLLECTION_NAME)
      .findOne({ target: testEmail, purpose: PURPOSE.RECOVERY_VERIFY_PHONE })
    expect(kept?.code).toMatch(/^\d{6}$/)
  })

  it('does not match a test number to a real account', async () => {
    await insertAccount()

    expect(
      await post('/recovery/start', {
        uid: 'uid-test-number',
        email: OLD_EMAIL,
        phone: '07700 900123'
      })
    ).toEqual({ status: 'not-matched' })
    expect(sendSms).not.toHaveBeenCalled()
  })

  it('locks the phone number out after too many requests', async () => {
    await insertAccount()

    for (let i = 0; i < 5; i++) {
      expect(
        await post('/recovery/start', {
          uid: `uid-lockout-${i}`,
          email: OLD_EMAIL,
          phone: PHONE
        })
      ).toEqual({ status: 'otp-issued' })
    }

    const locked = await post('/recovery/start', {
      uid: 'uid-lockout-5',
      email: OLD_EMAIL,
      phone: PHONE
    })
    expect(locked).toEqual({
      status: 'locked-out',
      lockedUntil: expect.any(String)
    })
  })

  it('does not count details that do not match against the request limit', async () => {
    await insertAccount()

    for (let i = 0; i < 5; i++) {
      expect(
        await post('/recovery/start', {
          uid: `uid-not-counted-${i}`,
          email: 'nobody@example.com',
          phone: PHONE
        })
      ).toEqual({ status: 'not-matched' })
    }

    expect(
      await post('/recovery/start', {
        uid: 'uid-not-counted-5',
        email: OLD_EMAIL,
        phone: PHONE
      })
    ).toEqual({ status: 'otp-issued' })
  })

  it('refuses the recovery purposes on the general OTP routes', async () => {
    const res = await inject({
      method: 'POST',
      url: '/otp/verify',
      payload: {
        uid: 'uid-general',
        code: '123456',
        purpose: PURPOSE.RECOVERY_VERIFY_PHONE,
        id: ACCOUNT_ID
      }
    })
    expect(res.statusCode).toBe(StatusCodes.BAD_REQUEST)
  })
})
