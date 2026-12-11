// @ts-expect-error - no types available for '@defra/cdp-auditing'
import { audit } from '@defra/cdp-auditing'
import {
  AuditEventMessageType,
  IdentityRecoveryNotMatchedReason
} from '@defra/forms-model'

import { PURPOSE } from '~/src/constants.js'
import {
  auditAccountRecovered,
  auditOtpIssued,
  auditOtpLockout,
  auditRecoveryDetailsNotMatched,
  auditRegistration,
  auditSignIn,
  auditSignOut
} from '~/src/lib/audit.js'
import { publishEvent } from '~/src/messaging/publish-base.js'

jest.mock('@defra/cdp-auditing', () => ({
  audit: jest.fn()
}))
jest.mock('~/src/messaging/publish-base.js')

describe('audit events', () => {
  it('records an OtpIssued event with the interaction, purpose, email and request count', () => {
    auditOtpIssued({
      uid: 'uid-1',
      purpose: PURPOSE.SIGNIN_VERIFY_EMAIL,
      email: 'citizen@example.com',
      requestCount: 1
    })

    expect(audit).toHaveBeenCalledTimes(1)
    expect(audit).toHaveBeenCalledWith({
      event: 'OtpIssued',
      email: 'citizen@example.com',
      uid: 'uid-1',
      purpose: 'SIGNIN_VERIFY_EMAIL',
      requestCount: '1'
    })
  })

  it('records an OtpIssued event with the phone number and account when a code is sent to a phone', () => {
    auditOtpIssued({
      uid: 'uid-1',
      purpose: PURPOSE.RECOVERY_VERIFY_PHONE,
      email: 'citizen@example.com',
      phone: '+447700900123',
      accountId: 'acc-1',
      requestCount: 2
    })

    expect(audit).toHaveBeenCalledTimes(1)
    expect(audit).toHaveBeenCalledWith({
      event: 'OtpIssued',
      email: 'citizen@example.com',
      uid: 'uid-1',
      purpose: 'RECOVERY_VERIFY_PHONE',
      phone: '+447700900123',
      accountId: 'acc-1',
      requestCount: '2'
    })
  })

  it('records an OtpLockedOut event with the unlock time as an ISO string', async () => {
    await auditOtpLockout(
      'uid-1',
      PURPOSE.ACCOUNT_CHANGE_PHONE_VERIFY_EMAIL,
      'citizen@example.com',
      new Date('2026-09-11T12:00:00.000Z')
    )

    expect(audit).toHaveBeenCalledTimes(1)
    expect(audit).toHaveBeenCalledWith({
      event: 'OtpLockedOut',
      email: 'citizen@example.com',
      uid: 'uid-1',
      lockedUntil: '2026-09-11T12:00:00.000Z'
    })
  })

  it('records a SignIn event with the account id, email and interaction', async () => {
    await auditSignIn('acc-1', 'citizen@example.com', 'uid-1')

    expect(audit).toHaveBeenCalledTimes(1)
    expect(audit).toHaveBeenCalledWith({
      event: 'SignIn',
      accountId: 'acc-1',
      email: 'citizen@example.com',
      uid: 'uid-1'
    })
  })

  it('records a SignOut event with the account id and email', async () => {
    await auditSignOut('acc-1', 'citizen@example.com')

    expect(audit).toHaveBeenCalledTimes(1)
    expect(audit).toHaveBeenCalledWith({
      event: 'SignOut',
      accountId: 'acc-1',
      email: 'citizen@example.com'
    })
  })

  it('records a Registration event with the account id, email and phone', async () => {
    await auditRegistration('acc-1', 'citizen@example.com', '+447911123456')

    expect(audit).toHaveBeenCalledTimes(1)
    expect(audit).toHaveBeenCalledWith({
      event: 'Registration',
      accountId: 'acc-1',
      email: 'citizen@example.com',
      phone: '+447911123456'
    })
  })

  it('records an AccountRecovered event and publishes an account recovered message', async () => {
    await auditAccountRecovered(
      'uid-1',
      'acc-1',
      '+447911123456',
      'old@example.com',
      'new@example.com'
    )

    expect(audit).toHaveBeenCalledTimes(1)
    expect(audit).toHaveBeenCalledWith({
      event: 'AccountRecovered',
      email: 'new@example.com',
      accountId: 'acc-1',
      uid: 'uid-1',
      phone: '+447911123456',
      oldEmail: 'old@example.com',
      newEmail: 'new@example.com'
    })
    expect(publishEvent).toHaveBeenCalledTimes(1)
    expect(publishEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: AuditEventMessageType.IDENTITY_ACCOUNT_RECOVERED,
        entityId: 'acc-1',
        data: {
          accountId: 'acc-1',
          uid: 'uid-1',
          phone: '+447911123456',
          changed: { old: 'old@example.com', new: 'new@example.com' }
        }
      })
    )
  })

  it('records a RecoveryDetailsNotMatched event and publishes a message without the details entered', async () => {
    await auditRecoveryDetailsNotMatched(
      'uid-1',
      'citizen@example.com',
      '+447911123456',
      IdentityRecoveryNotMatchedReason.PHONE_NOT_MATCHED
    )

    expect(audit).toHaveBeenCalledTimes(1)
    expect(audit).toHaveBeenCalledWith({
      event: 'RecoveryDetailsNotMatched',
      email: 'citizen@example.com',
      uid: 'uid-1',
      phone: '+447911123456',
      reason: 'PHONE_NOT_MATCHED'
    })
    expect(publishEvent).toHaveBeenCalledTimes(1)
    expect(publishEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: AuditEventMessageType.IDENTITY_RECOVERY_DETAILS_NOT_MATCHED,
        entityId: 'uid-1',
        createdBy: { id: 'uid-1', displayName: 'uid-1' },
        data: {
          uid: 'uid-1',
          reason: IdentityRecoveryNotMatchedReason.PHONE_NOT_MATCHED
        }
      })
    )
  })
})
