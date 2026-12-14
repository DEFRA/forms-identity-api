import { STATUS } from '~/src/constants.js'
import { logger } from '~/src/helpers/logging/logger.js'
import { auditAccountRecovered, auditSignIn } from '~/src/lib/audit.js'
import { client } from '~/src/mongo.js'
import {
  findByEmail,
  findById
} from '~/src/repositories/accounts-repository.js'
import { endAccountSessions } from '~/src/repositories/oidc-repository.js'
import { findOne, update } from '~/src/repositories/otps-repository.js'
import { applyEmailChange } from '~/src/services/account-service.js'
import { checkCode, issueCode } from '~/src/services/otp-service.js'
import {
  checkPhone,
  completeRecovery,
  requestRecoveryEmail,
  resendEmailCode,
  resendPhoneCode,
  verifyRecoveryPhone
} from '~/src/services/recovery-service.js'
import { createTransactionSession } from '~/test/helpers/transaction-session.js'

jest.mock('~/src/repositories/accounts-repository.js')
jest.mock('~/src/repositories/otps-repository.js')
jest.mock('~/src/services/account-service.js')
jest.mock('~/src/services/otp-service.js')
jest.mock('~/src/lib/audit.js')
jest.mock('~/src/repositories/oidc-repository.js')
jest.mock('~/src/mongo.js', () => ({
  client: { startSession: jest.fn() }
}))
jest.mock('~/src/helpers/logging/logger.js', () => ({
  logger: { error: jest.fn() }
}))

const uid = 'uid-1'
const accountId = 'acc-1'
const account = {
  _id: accountId,
  email: 'citizen@example.com',
  phone: '+447911123456',
  status: 'active'
}
const claim = {
  uid,
  purpose: 'RECOVERY_VERIFY_PHONE',
  verified: false,
  consumed: false,
  codeHash: 'hash'
}
const emailChanged = /** @type {const} */ ({
  status: STATUS.VALID,
  accountId,
  oldEmail: account.email,
  newEmail: 'new@example.com',
  phone: account.phone
})
const lockedOut = {
  status: STATUS.LOCKED_OUT,
  lockedUntil: '2026-11-24T12:00:00.000Z'
}

/**
 * A matched result from checkCode
 * @param {string | null} id - the accountId on the record
 */
function matched(id) {
  return /** @type {never} */ ({
    status: 'matched',
    doc: { accountId: id, target: account.phone },
    claim
  })
}

describe('recovery service', () => {
  /** @type {ReturnType<typeof createTransactionSession>} */
  let session

  beforeEach(() => {
    session = createTransactionSession()
    jest
      .mocked(client.startSession)
      .mockReturnValue(/** @type {never} */ (session))
  })

  describe('checkPhone', () => {
    it.each(['07911 123456', '+33 6 12 34 56 78', '07700 900123'])(
      'accepts the mobile number %p',
      (phone) => {
        expect(checkPhone(phone)).toEqual({ status: STATUS.VALID })
      }
    )

    it.each(['020 7946 0000', 'not a number'])('refuses %p', (phone) => {
      expect(checkPhone(phone)).toEqual({ status: STATUS.INVALID_PHONE })
    })
  })

  describe('resendPhoneCode', () => {
    it('returns invalid when there is no record for the interaction', async () => {
      jest.mocked(findOne).mockResolvedValueOnce(null)

      expect(await resendPhoneCode({ uid, language: 'en-GB' })).toEqual({
        status: STATUS.INVALID
      })
      expect(issueCode).not.toHaveBeenCalled()
    })

    it('returns invalid when the phone number on the account has changed', async () => {
      jest
        .mocked(findOne)
        .mockResolvedValueOnce(
          /** @type {never} */ ({ accountId, target: '+447911123457' })
        )
      jest
        .mocked(findById)
        .mockResolvedValueOnce(/** @type {never} */ (account))

      expect(await resendPhoneCode({ uid, language: 'en-GB' })).toEqual({
        status: STATUS.INVALID
      })
      expect(issueCode).not.toHaveBeenCalled()
    })

    it('returns invalid when the account has been deleted', async () => {
      jest
        .mocked(findOne)
        .mockResolvedValueOnce(
          /** @type {never} */ ({ accountId, target: account.phone })
        )
      jest.mocked(findById).mockResolvedValueOnce(null)

      expect(await resendPhoneCode({ uid, language: 'en-GB' })).toEqual({
        status: STATUS.INVALID
      })
      expect(issueCode).not.toHaveBeenCalled()
    })

    it('passes a lockout back', async () => {
      jest
        .mocked(findOne)
        .mockResolvedValueOnce(
          /** @type {never} */ ({ accountId, target: account.phone })
        )
      jest
        .mocked(findById)
        .mockResolvedValueOnce(/** @type {never} */ (account))
      jest.mocked(issueCode).mockResolvedValueOnce(lockedOut)

      expect(await resendPhoneCode({ uid, language: 'en-GB' })).toEqual(
        lockedOut
      )
    })
  })

  describe('verifyRecoveryPhone', () => {
    it('returns invalid when a concurrent request changed the record', async () => {
      jest.mocked(checkCode).mockResolvedValueOnce(matched(accountId))
      jest.mocked(update).mockResolvedValueOnce(false)

      expect(await verifyRecoveryPhone({ uid, code: '123456' })).toEqual({
        status: STATUS.INVALID
      })
    })

    it('checks the code and marks it verified in one transaction', async () => {
      jest.mocked(checkCode).mockResolvedValueOnce(matched(accountId))
      jest.mocked(update).mockResolvedValueOnce(true)

      expect(await verifyRecoveryPhone({ uid, code: '123456' })).toEqual({
        status: STATUS.VALID
      })
      expect(session.withTransaction).toHaveBeenCalledTimes(1)
      expect(checkCode).toHaveBeenCalledWith(
        expect.objectContaining({ uid, purpose: 'RECOVERY_VERIFY_PHONE' }),
        '123456',
        undefined,
        session
      )
      expect(update).toHaveBeenCalledWith(
        claim,
        expect.objectContaining({ verified: true }),
        session
      )
    })
  })

  describe('requestRecoveryEmail', () => {
    it('passes a lockout back without auditing a request', async () => {
      jest
        .mocked(findOne)
        .mockResolvedValueOnce(/** @type {never} */ ({ accountId }))
      jest
        .mocked(findById)
        .mockResolvedValueOnce(/** @type {never} */ (account))
      jest.mocked(findByEmail).mockResolvedValueOnce(null)
      jest.mocked(issueCode).mockResolvedValueOnce(lockedOut)

      expect(
        await requestRecoveryEmail({
          uid,
          email: 'new@example.com',
          language: 'en-GB'
        })
      ).toEqual(lockedOut)
    })

    it('returns invalid when the verified phone record has no account', async () => {
      jest
        .mocked(findOne)
        .mockResolvedValueOnce(/** @type {never} */ ({ accountId: null }))

      expect(
        await requestRecoveryEmail({
          uid,
          email: 'new@example.com',
          language: 'en-GB'
        })
      ).toEqual({ status: STATUS.INVALID })
    })
  })

  describe('resendEmailCode', () => {
    it('returns invalid when no code was sent to a new address', async () => {
      jest.mocked(findOne).mockResolvedValueOnce(null)

      expect(await resendEmailCode({ uid, language: 'en-GB' })).toEqual({
        status: STATUS.INVALID
      })
    })
  })

  describe('completeRecovery', () => {
    it('refuses a matched record that has no account', async () => {
      jest.mocked(checkCode).mockResolvedValueOnce(matched(null))

      expect(
        await completeRecovery({ uid, code: '123456', language: 'en-GB' })
      ).toEqual({
        status: STATUS.INVALID
      })
    })

    it('returns invalid when a concurrent request changed the record', async () => {
      jest.mocked(checkCode).mockResolvedValueOnce(matched(accountId))
      jest.mocked(update).mockResolvedValueOnce(false)

      expect(
        await completeRecovery({ uid, code: '123456', language: 'en-GB' })
      ).toEqual({
        status: STATUS.INVALID
      })
      expect(applyEmailChange).not.toHaveBeenCalled()
    })

    it('changes the email address in the language of the journey and signs in', async () => {
      jest.mocked(checkCode).mockResolvedValueOnce(matched(accountId))
      jest.mocked(update).mockResolvedValueOnce(true)
      jest.mocked(applyEmailChange).mockResolvedValueOnce(emailChanged)
      jest.mocked(endAccountSessions).mockResolvedValueOnce([])

      expect(
        await completeRecovery({ uid, code: '123456', language: 'cy' })
      ).toEqual({ status: STATUS.SIGNED_IN, accountId, endedSessions: [] })
      expect(applyEmailChange).toHaveBeenCalledWith({
        uid,
        accountId,
        phonePurpose: 'RECOVERY_VERIFY_PHONE',
        emailPurpose: 'RECOVERY_VERIFY_EMAIL',
        language: 'cy',
        audit: expect.any(Function)
      })
      expect(checkCode).toHaveBeenCalledWith(
        expect.objectContaining({ uid, purpose: 'RECOVERY_VERIFY_EMAIL' }),
        '123456',
        undefined,
        session
      )
      expect(update).toHaveBeenCalledWith(claim, { verified: true }, session)
    })

    it('audits the recovery and the sign-in in the email change transaction', async () => {
      jest.mocked(checkCode).mockResolvedValueOnce(matched(accountId))
      jest.mocked(update).mockResolvedValueOnce(true)
      jest.mocked(applyEmailChange).mockResolvedValueOnce(emailChanged)
      jest.mocked(endAccountSessions).mockResolvedValueOnce([])

      await completeRecovery({ uid, code: '123456', language: 'en-GB' })

      expect(auditAccountRecovered).not.toHaveBeenCalled()

      const { audit } = jest.mocked(applyEmailChange).mock.calls[0][0]
      await audit(emailChanged)

      expect(auditAccountRecovered).toHaveBeenCalledWith(
        uid,
        accountId,
        account.phone,
        account.email,
        'new@example.com'
      )
      expect(auditSignIn).toHaveBeenCalledWith(
        accountId,
        'new@example.com',
        uid
      )
    })

    it('ends the other sessions of the account and returns them', async () => {
      const endedSessions = [{ clientId: 'forms-runner', sid: 'sid-1' }]
      jest.mocked(checkCode).mockResolvedValueOnce(matched(accountId))
      jest.mocked(update).mockResolvedValueOnce(true)
      jest.mocked(applyEmailChange).mockResolvedValueOnce(emailChanged)
      jest.mocked(endAccountSessions).mockResolvedValueOnce(endedSessions)

      expect(
        await completeRecovery({ uid, code: '123456', language: 'en-GB' })
      ).toEqual({ status: STATUS.SIGNED_IN, accountId, endedSessions })
      expect(endAccountSessions).toHaveBeenCalledWith(accountId)
    })

    it('still signs in when the other sessions cannot be ended', async () => {
      const error = new Error('Mongo is down')
      jest.mocked(checkCode).mockResolvedValueOnce(matched(accountId))
      jest.mocked(update).mockResolvedValueOnce(true)
      jest.mocked(applyEmailChange).mockResolvedValueOnce(emailChanged)
      jest.mocked(endAccountSessions).mockRejectedValueOnce(error)

      expect(
        await completeRecovery({ uid, code: '123456', language: 'en-GB' })
      ).toEqual({ status: STATUS.SIGNED_IN, accountId, endedSessions: [] })
      expect(logger.error).toHaveBeenCalledWith(error, expect.any(String))
    })

    it('ends no sessions when the email change is refused', async () => {
      jest.mocked(checkCode).mockResolvedValueOnce(matched(accountId))
      jest.mocked(update).mockResolvedValueOnce(true)
      jest
        .mocked(applyEmailChange)
        .mockResolvedValueOnce({ status: STATUS.ALREADY_IN_USE })

      await completeRecovery({ uid, code: '123456', language: 'en-GB' })

      expect(endAccountSessions).not.toHaveBeenCalled()
    })

    it('passes back a refusal from the email change', async () => {
      jest.mocked(checkCode).mockResolvedValueOnce(matched(accountId))
      jest.mocked(update).mockResolvedValueOnce(true)
      jest
        .mocked(applyEmailChange)
        .mockResolvedValueOnce({ status: STATUS.ALREADY_IN_USE })

      expect(
        await completeRecovery({ uid, code: '123456', language: 'en-GB' })
      ).toEqual({
        status: STATUS.ALREADY_IN_USE
      })
    })
  })
})
