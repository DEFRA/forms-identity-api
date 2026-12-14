import Joi from 'joi'

import { CY, EN_GB } from '~/src/constants.js'
import { serviceNameSchema } from '~/src/routes/otp.js'
import {
  checkPhone,
  completeRecovery,
  requestRecoveryEmail,
  resendEmailCode,
  resendPhoneCode,
  startRecovery,
  verifyRecoveryPhone
} from '~/src/services/recovery-service.js'

const uidSchema = Joi.string().required()

const messageOptionsKeys = {
  language: Joi.string().valid(EN_GB, CY).default(EN_GB),
  // The name comes from the authorisation request, which the browser can
  // change, so it is shortened and has URL-like words removed before it is
  // put in a message, as on the /otp routes
  serviceName: serviceNameSchema.optional()
}

/**
 * Account recovery routes ("I can't access my email"), consumed only by
 * forms-identity-ui over the internal network (this whole service is private
 * in CDP). None of them accepts an account id: the account is found from the
 * email address in the first step, and read from the OTP records after that.
 */
export default /** @type {ServerRoute[]} */ ([
  {
    method: 'POST',
    path: '/recovery/start',
    options: {
      validate: {
        payload: Joi.object({
          uid: uidSchema,
          email: Joi.string().trim().email().required(),
          phone: Joi.string().trim().required(),
          ...messageOptionsKeys
        })
      }
    },
    handler(request) {
      return startRecovery(
        /** @type {{ uid: string, email: string, phone: string, language: string, serviceName?: string }} */ (
          request.payload
        )
      )
    }
  },
  {
    method: 'POST',
    path: '/recovery/phone/check',
    options: {
      validate: {
        payload: Joi.object({ phone: Joi.string().trim().required() })
      }
    },
    handler(request) {
      return checkPhone(
        /** @type {{ phone: string }} */ (request.payload).phone
      )
    }
  },
  {
    method: 'POST',
    path: '/recovery/phone/resend',
    options: {
      validate: {
        payload: Joi.object({ uid: uidSchema, ...messageOptionsKeys })
      }
    },
    handler(request) {
      return resendPhoneCode(
        /** @type {{ uid: string, language: string, serviceName?: string }} */ (
          request.payload
        )
      )
    }
  },
  {
    method: 'POST',
    path: '/recovery/phone/verify',
    options: {
      validate: {
        payload: Joi.object({
          uid: uidSchema,
          code: Joi.string().allow('').required()
        })
      }
    },
    handler(request) {
      return verifyRecoveryPhone(
        /** @type {{ uid: string, code: string }} */ (request.payload)
      )
    }
  },
  {
    method: 'POST',
    path: '/recovery/email',
    options: {
      validate: {
        payload: Joi.object({
          uid: uidSchema,
          email: Joi.string().trim().email().required(),
          ...messageOptionsKeys
        })
      }
    },
    handler(request) {
      return requestRecoveryEmail(
        /** @type {{ uid: string, email: string, language: string, serviceName?: string }} */ (
          request.payload
        )
      )
    }
  },
  {
    method: 'POST',
    path: '/recovery/email/resend',
    options: {
      validate: {
        payload: Joi.object({ uid: uidSchema, ...messageOptionsKeys })
      }
    },
    handler(request) {
      return resendEmailCode(
        /** @type {{ uid: string, language: string, serviceName?: string }} */ (
          request.payload
        )
      )
    }
  },
  {
    method: 'POST',
    path: '/recovery/complete',
    options: {
      validate: {
        payload: Joi.object({
          uid: uidSchema,
          code: Joi.string().allow('').required(),
          language: messageOptionsKeys.language
        })
      }
    },
    handler(request) {
      return completeRecovery(
        /** @type {{ uid: string, code: string, language: string }} */ (
          request.payload
        )
      )
    }
  }
])

/**
 * @import { ServerRoute } from '@hapi/hapi'
 */
