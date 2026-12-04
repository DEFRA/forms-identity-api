import { config } from '~/src/config/index.js'
import { CY } from '~/src/constants.js'
import { logger } from '~/src/helpers/logging/logger.js'
import {
  getEmailChangedNewAddressContent,
  getEmailChangedPreviousAddressContent
} from '~/src/helpers/notice-content.js'
import { sendEmail } from '~/src/lib/notify.js'
import { isTestAddress } from '~/src/services/test-otp-service.js'

const EMAIL_CHANGED_ENGLISH_TEMPLATE_ID = config.get(
  'otp.notify.emailChangedEnglishTemplateId'
)
const EMAIL_CHANGED_WELSH_TEMPLATE_ID = config.get(
  'otp.notify.emailChangedWelshTemplateId'
)

/**
 * Tells the new email address on an account that the email address has been
 * changed to it.
 *
 * The change is already saved when this runs, so a failure to send is logged
 * rather than thrown: the user must still see the change succeed. A test
 * address has no mailbox, so nothing is sent to it.
 * @param {string} email - the new email address
 * @param {string} language - the language of the journey that made the change
 */
export async function sendEmailChangedToNewAddress(email, language) {
  await sendEmailChangedEmail(
    email,
    language,
    getEmailChangedNewAddressContent(language),
    'failed to tell the new email address of the change'
  )
}

/**
 * Tells the previous email address on an account that the email address has
 * been changed, so that the owner can act if they did not make the change.
 *
 * The change is already saved when this runs, so a failure to send is logged
 * rather than thrown: the user must still see the change succeed. A test
 * address has no mailbox, so nothing is sent to it.
 * @param {string} email - the previous email address
 * @param {string} language - the language of the journey that made the change
 */
export async function sendEmailChangedToPreviousAddress(email, language) {
  await sendEmailChangedEmail(
    email,
    language,
    getEmailChangedPreviousAddressContent(language),
    'failed to tell the previous email address of the change'
  )
}

/**
 * Sends an email about a change of email address through the email-changed
 * Notify template, which must contain ((subject)) and ((content)).
 * @param {string} email - recipient
 * @param {string} language - the language of the journey that made the change
 * @param {NoticeContent} notice - the subject and body to send
 * @param {string} failureMessage - logged when the email cannot be sent
 */
async function sendEmailChangedEmail(email, language, notice, failureMessage) {
  if (isTestAddress(email)) {
    return
  }

  const templateId =
    language === CY
      ? EMAIL_CHANGED_WELSH_TEMPLATE_ID
      : EMAIL_CHANGED_ENGLISH_TEMPLATE_ID

  try {
    await sendEmail(templateId, email, {
      subject: notice.subject,
      content: notice.content
    })
  } catch (err) {
    logger.error(err, `[emailChangedNotice] ${failureMessage}`)
  }
}

/**
 * @import { NoticeContent } from '~/src/helpers/notice-content.js'
 */
