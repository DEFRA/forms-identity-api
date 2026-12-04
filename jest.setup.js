process.env.NODE_ENV = 'test'
process.env.HOST = '0.0.0.0'
process.env.PORT = '3010'
process.env.SERVICE = 'forms-identity-api'
process.env.SERVICE_VERSION = 'test'
process.env.AWS_EMF_ENVIRONMENT = 'Local'

process.env.LOG_ENABLED = 'false'
process.env.LOG_LEVEL = 'debug'
process.env.LOG_FORMAT = 'pino-pretty'

process.env.MONGO_URI =
  'mongodb://localhost:27017/?replicaSet=rs0&directConnection=true'
process.env.MONGO_DATABASE = 'forms-identity-api'

process.env.HTTP_PROXY = ''

// Notify test values — the non-hex 'z' uuids keep GitHub push protection
// (which pattern-matches real Notify keys) from firing on this file. The two
// uuids differ so tests can tell the service id (first) from the key id (last)
process.env.NOTIFY_API_KEY =
  'test_key-zzzzzzzz-zzzz-zzzz-zzzz-servicezzzzz-zzzzzzzz-zzzz-zzzz-zzzz-apikeyzzzzzz'
process.env.NOTIFY_OTP_ENGLISH_TEMPLATE_ID =
  'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'
process.env.NOTIFY_OTP_WELSH_TEMPLATE_ID =
  'wwwwwwww-wwww-wwww-wwww-wwwwwwwwwwww'
process.env.NOTIFY_OTP_SMS_ENGLISH_TEMPLATE_ID =
  'texteeee-eeee-eeee-eeee-eeeeeeeeeeee'
process.env.NOTIFY_OTP_SMS_WELSH_TEMPLATE_ID =
  'textwwww-wwww-wwww-wwww-wwwwwwwwwwww'
process.env.NOTIFY_EMAIL_CHANGED_ENGLISH_TEMPLATE_ID =
  'changeee-eeee-eeee-eeee-eeeeeeeeeeee'
process.env.NOTIFY_EMAIL_CHANGED_WELSH_TEMPLATE_ID =
  'changeww-wwww-wwww-wwww-wwwwwwwwwwww'
process.env.NOTIFY_REPLY_TO_ID = 'zzzzzzzz-zzzz-zzzz-zzzz-replytozzzzz'
process.env.TRACING_HEADER = 'x-cdp-request-id'

// Pinned to the config defaults so a developer's local .env (which dotenv
// loads but will not override) cannot change the limits the tests assert on
process.env.OTP_LOCKOUT_MAX_REQUESTS = '5'
process.env.OTP_LOCKOUT_WINDOW_SECONDS = '7200'
process.env.OTP_LOCKOUT_DURATION_SECONDS = '7200'
process.env.OTP_TEST_READ_SECRET = 'a-test-secret-of-32-characters-x'

process.env.AWS_REGION = 'eu-west-2'
process.env.SNS_ENDPOINT = 'http://localhost:4566'
process.env.SNS_TOPIC_ARN =
  'arn:aws:sns:eu-west-2:000000000000:forms_identity_events'
