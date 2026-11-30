import Boom from '@hapi/boom'
import Joi from 'joi'

import { EN_GB, PURPOSE, TRANSPORT } from '~/src/constants.js'
import { getTransportType, isRecoveryPurpose } from '~/src/routes/otp-helper.js'
import { findOtp, requestOtp, verifyOtp } from '~/src/services/otp-service.js'

const transportSchema = Joi.string()
  .valid(...Object.keys(TRANSPORT))
  .default(TRANSPORT.EMAIL)
const purposeSchema = Joi.string()
  .valid(...Object.keys(PURPOSE))
  .default(PURPOSE.SIGNIN_VERIFY_EMAIL)

// The recovery purposes are issued and verified only through the /recovery
// routes, which find the account themselves rather than trust the caller
const nonRecoveryPurposeSchema = Joi.string()
  .valid(
    ...Object.values(PURPOSE).filter((purpose) => !isRecoveryPurpose(purpose))
  )
  .default(PURPOSE.SIGNIN_VERIFY_EMAIL)

/**
 * Domain routes for OTP operations, consumed only by forms-identity-ui over the
 * internal network (this whole service is private in CDP).
 */
export default /** @type {ServerRoute[]} */ ([
  {
    method: 'POST',
    path: '/otp/request',
    options: {
      validate: {
        payload: Joi.object({
          uid: Joi.string().required(),
          transport: transportSchema,
          purpose: nonRecoveryPurposeSchema,
          // Account id should only be allowed for ACCOUNT_ purposes
          accountId: Joi.when('purpose', {
            is: PURPOSE.SIGNIN_VERIFY_EMAIL,
            then: Joi.forbidden(),
            otherwise: Joi.string().required()
          }),
          target: Joi.when('transport', {
            is: TRANSPORT.EMAIL,
            then: Joi.string().email().required(),
            otherwise: Joi.forbidden()
          }),
          serviceName: Joi.string().optional(),
          language: Joi.string().optional()
        })
      }
    },
    handler(request) {
      const {
        uid,
        transport,
        purpose,
        accountId,
        target,
        serviceName,
        language = EN_GB
      } = /** @type {{ uid: string, transport: TransportType, purpose: PurposeType, accountId?: string, target: string, serviceName?: string, language: string }} */ (
        request.payload
      )
      // Further guards (in addition to Joi schema)
      if (
        getTransportType(purpose) === TRANSPORT.EMAIL &&
        transport !== TRANSPORT.EMAIL
      ) {
        throw Boom.badRequest()
      }
      if (
        getTransportType(purpose) === TRANSPORT.SMS &&
        transport !== TRANSPORT.SMS
      ) {
        throw Boom.badRequest()
      }
      return requestOtp(uid, target, transport, purpose, {
        serviceName,
        language,
        accountId
      })
    }
  },
  {
    method: 'POST',
    path: '/otp/verify',
    options: {
      validate: {
        payload: Joi.object({
          uid: Joi.string().required(),
          code: Joi.string().allow('').required(),
          id: Joi.when('purpose', {
            is: PURPOSE.SIGNIN_VERIFY_EMAIL,
            then: Joi.forbidden(),
            otherwise: Joi.string().required()
          }),
          purpose: nonRecoveryPurposeSchema
        })
      }
    },
    handler(request) {
      const { uid, code, id, purpose } =
        /** @type {{ uid: string, code: string, purpose: PurposeType, id?: string }} */ (
          request.payload
        )
      return verifyOtp(uid, code, purpose, id)
    }
  },
  {
    method: 'GET',
    path: '/otp/{uid}/{purpose?}',
    options: {
      validate: {
        params: Joi.object({
          uid: Joi.string().required(),
          purpose: purposeSchema
        })
      }
    },
    handler(request) {
      const { uid, purpose } =
        /** @type {{ uid: string, purpose: PurposeType }} */ (request.params)
      return findOtp(uid, purpose)
    }
  }
])

/**
 * @import { ServerRoute } from '@hapi/hapi'
 * @import { PurposeType, TransportType } from '~/src/constants.js'
 */
