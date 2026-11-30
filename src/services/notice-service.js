import { config } from '~/src/config/index.js'
import { CY } from '~/src/constants.js'
import { logger } from '~/src/helpers/logging/logger.js'
import { sendEmail } from '~/src/lib/notify.js'
import { isTestAddress } from '~/src/services/test-otp-service.js'

const EMAIL_CHANGED_ENGLISH_TEMPLATE_ID = config.get(
  'otp.notify.emailChangedEnglishTemplateId'
)
const EMAIL_CHANGED_WELSH_TEMPLATE_ID = config.get(
  'otp.notify.emailChangedWelshTemplateId'
)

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
export async function sendEmailChangedNotice(email, language) {
  if (isTestAddress(email)) {
    return
  }

  const templateId =
    language === CY
      ? EMAIL_CHANGED_WELSH_TEMPLATE_ID
      : EMAIL_CHANGED_ENGLISH_TEMPLATE_ID

  try {
    await sendEmail(templateId, email, {})
  } catch (err) {
    logger.error(
      err,
      '[emailChangedNotice] failed to tell the previous email address of the change'
    )
  }
}
