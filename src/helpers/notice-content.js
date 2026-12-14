import { CY } from '~/src/constants.js'

const HELPLINE_URL = 'https://www.gov.uk/guidance/contact-defra'

/**
 * The email sent to the new address when the email address on an account is
 * changed, by language.
 * @type {{ en: NoticeContent, cy: NoticeContent }}
 */
const EMAIL_CHANGED_NEW_ADDRESS = {
  en: {
    subject: 'Your email address has been changed',
    content: [
      'The email address for your Defra Forms sign-in has been changed to this address.',
      'Use this email address the next time you sign in.',
      `If you have any questions, contact the Defra Helpline: ${HELPLINE_URL}`
    ].join('\n\n')
  },
  cy: {
    subject: "Mae eich cyfeiriad e-bost wedi'i newid",
    content: [
      "Mae'r cyfeiriad e-bost ar gyfer eich manylion mewngofnodi Ffurflenni Defra wedi'i newid i'r cyfeiriad hwn.",
      'Defnyddiwch y cyfeiriad e-bost hwn y tro nesaf y byddwch yn mewngofnodi.',
      `Os oes gennych unrhyw gwestiynau, cysylltwch â Llinell Gymorth Defra: ${HELPLINE_URL}`
    ].join('\n\n')
  }
}

/**
 * The email sent to the previous address when the email address on an
 * account is changed, by language. It does not name the new address, because
 * whoever can read the previous mailbox may not be the owner of the account.
 * @type {{ en: NoticeContent, cy: NoticeContent }}
 */
const EMAIL_CHANGED_PREVIOUS_ADDRESS = {
  en: {
    subject: 'Your email address has been changed',
    content: [
      'The email address for your Defra Forms sign-in has been changed. You will no longer get emails about your sign-in at this address.',
      'If you made this change, you do not need to do anything.',
      `If you did not make this change, contact the Defra Helpline straight away: ${HELPLINE_URL}`
    ].join('\n\n')
  },
  cy: {
    subject: "Mae eich cyfeiriad e-bost wedi'i newid",
    content: [
      "Mae'r cyfeiriad e-bost ar gyfer eich manylion mewngofnodi Ffurflenni Defra wedi'i newid. Ni fyddwch yn cael negeseuon e-bost am eich manylion mewngofnodi yn y cyfeiriad hwn mwyach.",
      "Os gwnaethoch chi'r newid hwn, nid oes angen i chi wneud unrhyw beth.",
      `Os na wnaethoch chi'r newid hwn, cysylltwch â Llinell Gymorth Defra ar unwaith: ${HELPLINE_URL}`
    ].join('\n\n')
  }
}

/**
 * Gets the subject and body of the email sent to the new address when the
 * email address on an account is changed
 * @param {string} language
 * @returns {NoticeContent}
 */
export function getEmailChangedNewAddressContent(language) {
  return language === CY
    ? EMAIL_CHANGED_NEW_ADDRESS.cy
    : EMAIL_CHANGED_NEW_ADDRESS.en
}

/**
 * Gets the subject and body of the email sent to the previous address when
 * the email address on an account is changed
 * @param {string} language
 * @returns {NoticeContent}
 */
export function getEmailChangedPreviousAddressContent(language) {
  return language === CY
    ? EMAIL_CHANGED_PREVIOUS_ADDRESS.cy
    : EMAIL_CHANGED_PREVIOUS_ADDRESS.en
}

/**
 * @typedef {{ subject: string, content: string }} NoticeContent
 */
