import { logger } from '~/src/helpers/logging/logger.js'
import { sendEmail } from '~/src/lib/notify.js'
import { sendEmailChangedNotice } from '~/src/services/notice-service.js'

jest.mock('~/src/lib/notify.js')
jest.mock('~/src/helpers/logging/logger.js', () => ({
  logger: { error: jest.fn() }
}))

describe('notice service', () => {
  describe('sendEmailChangedNotice', () => {
    it('sends the English email to the previous address', async () => {
      await sendEmailChangedNotice('old@example.com', 'en-GB')

      expect(sendEmail).toHaveBeenCalledWith(
        process.env.NOTIFY_EMAIL_CHANGED_ENGLISH_TEMPLATE_ID,
        'old@example.com',
        {}
      )
    })

    it('sends the Welsh email when the journey was in Welsh', async () => {
      await sendEmailChangedNotice('old@example.com', 'cy')

      expect(sendEmail).toHaveBeenCalledWith(
        process.env.NOTIFY_EMAIL_CHANGED_WELSH_TEMPLATE_ID,
        'old@example.com',
        {}
      )
    })

    it('sends nothing to a test address', async () => {
      await sendEmailChangedNotice('old@example.forms.defra.gov.uk', 'en-GB')

      expect(sendEmail).not.toHaveBeenCalled()
    })

    it('logs a failure to send rather than throwing', async () => {
      const error = new Error('Notify is down')
      jest.mocked(sendEmail).mockRejectedValueOnce(error)

      await expect(
        sendEmailChangedNotice('old@example.com', 'en-GB')
      ).resolves.toBeUndefined()
      expect(logger.error).toHaveBeenCalledWith(error, expect.any(String))
    })
  })
})
