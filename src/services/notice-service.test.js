import { logger } from '~/src/helpers/logging/logger.js'
import { sendEmail } from '~/src/lib/notify.js'
import {
  sendEmailChangedToNewAddress,
  sendEmailChangedToPreviousAddress
} from '~/src/services/notice-service.js'

jest.mock('~/src/lib/notify.js')
jest.mock('~/src/helpers/logging/logger.js', () => ({
  logger: { error: jest.fn() }
}))

describe('notice service', () => {
  describe('sendEmailChangedToNewAddress', () => {
    it('sends the English email to the new address', async () => {
      await sendEmailChangedToNewAddress('new@example.com', 'en-GB')

      expect(sendEmail).toHaveBeenCalledWith(
        process.env.NOTIFY_EMAIL_CHANGED_ENGLISH_TEMPLATE_ID,
        'new@example.com',
        {
          subject: 'Your email address has been changed',
          content: expect.stringContaining(
            'The email address for your Defra Forms sign-in has been changed to this address.'
          )
        }
      )
    })

    it('sends the Welsh email when the journey was in Welsh', async () => {
      await sendEmailChangedToNewAddress('new@example.com', 'cy')

      expect(sendEmail).toHaveBeenCalledWith(
        process.env.NOTIFY_EMAIL_CHANGED_WELSH_TEMPLATE_ID,
        'new@example.com',
        {
          subject: "Mae eich cyfeiriad e-bost wedi'i newid",
          content: expect.stringContaining("wedi'i newid i'r cyfeiriad hwn.")
        }
      )
    })

    it('sends nothing to a test address', async () => {
      await sendEmailChangedToNewAddress(
        'new@example.forms.defra.gov.uk',
        'en-GB'
      )

      expect(sendEmail).not.toHaveBeenCalled()
    })

    it('logs a failure to send rather than throwing', async () => {
      const error = new Error('Notify is down')
      jest.mocked(sendEmail).mockRejectedValueOnce(error)

      await expect(
        sendEmailChangedToNewAddress('new@example.com', 'en-GB')
      ).resolves.toBeUndefined()
      expect(logger.error).toHaveBeenCalledWith(error, expect.any(String))
    })
  })

  describe('sendEmailChangedToPreviousAddress', () => {
    it('sends the English email to the previous address', async () => {
      await sendEmailChangedToPreviousAddress('old@example.com', 'en-GB')

      expect(sendEmail).toHaveBeenCalledWith(
        process.env.NOTIFY_EMAIL_CHANGED_ENGLISH_TEMPLATE_ID,
        'old@example.com',
        {
          subject: 'Your email address has been changed',
          content: expect.stringContaining(
            'If you did not make this change, contact the Defra Helpline straight away'
          )
        }
      )
    })

    it('sends the Welsh email when the journey was in Welsh', async () => {
      await sendEmailChangedToPreviousAddress('old@example.com', 'cy')

      expect(sendEmail).toHaveBeenCalledWith(
        process.env.NOTIFY_EMAIL_CHANGED_WELSH_TEMPLATE_ID,
        'old@example.com',
        {
          subject: "Mae eich cyfeiriad e-bost wedi'i newid",
          content: expect.stringContaining(
            "Os na wnaethoch chi'r newid hwn, cysylltwch â Llinell Gymorth Defra ar unwaith"
          )
        }
      )
    })

    it('sends nothing to a test address', async () => {
      await sendEmailChangedToPreviousAddress(
        'old@example.forms.defra.gov.uk',
        'en-GB'
      )

      expect(sendEmail).not.toHaveBeenCalled()
    })

    it('logs a failure to send rather than throwing', async () => {
      const error = new Error('Notify is down')
      jest.mocked(sendEmail).mockRejectedValueOnce(error)

      await expect(
        sendEmailChangedToPreviousAddress('old@example.com', 'en-GB')
      ).resolves.toBeUndefined()
      expect(logger.error).toHaveBeenCalledWith(error, expect.any(String))
    })
  })
})
