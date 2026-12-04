import { PURPOSE, TRANSPORT } from '~/src/constants.js'
import { getTransportType } from '~/src/helpers/transport-helper.js'

describe('transport-helper', () => {
  describe('getTransportType', () => {
    it.each([
      [PURPOSE.SIGNIN_VERIFY_EMAIL, TRANSPORT.EMAIL],
      [PURPOSE.ACCOUNT_CHANGE_EMAIL_VERIFY_PHONE, TRANSPORT.SMS],
      [PURPOSE.ACCOUNT_CHANGE_EMAIL_VERIFY_EMAIL, TRANSPORT.EMAIL],
      [PURPOSE.ACCOUNT_CHANGE_PHONE_VERIFY_EMAIL, TRANSPORT.EMAIL],
      [PURPOSE.ACCOUNT_DELETE_ACCOUNT_VERIFY_EMAIL, TRANSPORT.EMAIL],
      [PURPOSE.RECOVERY_VERIFY_PHONE, TRANSPORT.SMS],
      [PURPOSE.RECOVERY_VERIFY_EMAIL, TRANSPORT.EMAIL]
    ])('should return the transport for %s', (purpose, transport) => {
      expect(getTransportType(purpose)).toBe(transport)
    })
  })
})
