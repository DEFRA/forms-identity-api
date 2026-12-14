import { config } from '~/src/config/index.js'

describe('config', () => {
  it('should use the test environment variables', () => {
    expect(config.get('env')).toBe('test')
    expect(config.get('host')).toBe('0.0.0.0')
    expect(config.get('port')).toBe(3010)
    expect(config.get('isTest')).toBe(true)
    expect(config.get('isProduction')).toBe(false)
  })

  it('should configure the service metadata', () => {
    expect(config.get('serviceName')).toBe('forms-identity-api')
    expect(config.get('serviceVersion')).toBe('test')
  })

  it('should configure logging', () => {
    expect(config.get('log.enabled')).toBe(false)
    expect(config.get('log.level')).toBe('debug')
    expect(config.get('log.format')).toBe('pino-pretty')
  })

  it('should configure mongodb', () => {
    expect(config.get('mongo.uri')).toBe(
      'mongodb://localhost:27017/?replicaSet=rs0&directConnection=true'
    )
    expect(config.get('mongo.databaseName')).toBe('forms-identity-api')
  })

  it('should configure request tracing', () => {
    expect(config.get('tracing.header')).toBe('x-cdp-request-id')
  })

  it('should configure one-time codes', () => {
    expect(config.get('otp.ttlSeconds')).toBe(900)
    expect(config.get('otp.maxAttempts')).toBe(5)
  })

  it('should configure the request lockout as five codes per two hours', () => {
    expect(config.get('otp.lockout.maxRequests')).toBe(5)
    expect(config.get('otp.lockout.windowSeconds')).toBe(7200)
    expect(config.get('otp.lockout.durationSeconds')).toBe(7200)
  })

  it('should read the test secret from the environment', () => {
    expect(config.get('otp.testRead.secret')).toBe(
      process.env.OTP_TEST_READ_SECRET
    )
  })

  it('should read Notify credentials from the environment', () => {
    expect(config.get('otp.notify.apiKey')).toBe(process.env.NOTIFY_API_KEY)
    expect(config.get('otp.notify.englishTemplateId')).toBe(
      process.env.NOTIFY_OTP_ENGLISH_TEMPLATE_ID
    )
    expect(config.get('otp.notify.welshTemplateId')).toBe(
      process.env.NOTIFY_OTP_WELSH_TEMPLATE_ID
    )
    expect(config.get('otp.notify.smsEnglishTemplateId')).toBe(
      process.env.NOTIFY_OTP_SMS_ENGLISH_TEMPLATE_ID
    )
    expect(config.get('otp.notify.smsWelshTemplateId')).toBe(
      process.env.NOTIFY_OTP_SMS_WELSH_TEMPLATE_ID
    )
    expect(config.get('otp.notify.emailChangedTemplateId')).toBe(
      process.env.NOTIFY_EMAIL_CHANGED_TEMPLATE_ID
    )
  })

  describe('the email-changed template', () => {
    const original = process.env.NOTIFY_EMAIL_CHANGED_TEMPLATE_ID

    afterEach(() => {
      process.env.NOTIFY_EMAIL_CHANGED_TEMPLATE_ID = original
    })

    /**
     * Loads a fresh copy of the config, which validates on load. The `.env`
     * file is not read, so that a value in it cannot fill in a missing one.
     */
    function loadConfig() {
      jest.isolateModules(() => {
        jest.doMock('dotenv/config', () => ({}))
        jest.requireActual('~/src/config/index.js')
      })
    }

    it('is refused when it is empty', () => {
      process.env.NOTIFY_EMAIL_CHANGED_TEMPLATE_ID = ''

      expect(loadConfig).toThrow(
        'otp.notify.emailChangedTemplateId: must be a string with a value'
      )
    })

    it('is refused when it is missing', () => {
      delete process.env.NOTIFY_EMAIL_CHANGED_TEMPLATE_ID

      expect(loadConfig).toThrow(
        'otp.notify.emailChangedTemplateId: must be a string with a value'
      )
    })
  })
})
