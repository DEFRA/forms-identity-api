import os from 'node:os'

import { MongoClient } from 'mongodb'

import { config } from '~/src/config/index.js'
import { secureContext } from '~/src/secure-context.js'

const isSecureContextEnabled = config.get('isSecureContextEnabled')

export const ACCOUNTS_COLLECTION_NAME = 'accounts'
export const OTPS_COLLECTION_NAME = 'otps'
export const OTP_LOCKOUTS_COLLECTION_NAME = 'otp-lockouts'
export const TEST_OTPS_COLLECTION_NAME = 'test-otps'

/**
 * oidc-provider artifact collections (one snake_cased collection per model,
 * written via the persistence endpoints). Listed so `prepareDb` can create
 * their indexes up front.
 */
export const OIDC_COLLECTION_NAMES = [
  'session',
  'interaction',
  'grant',
  'authorization_code',
  'access_token',
  'refresh_token',
  // one row per client assertion id, so a captured assertion cannot be
  // replayed within its lifetime — required by private_key_jwt client auth
  'replay_detection',
  // one row per pushed authorization request, read back once via request_uri
  'pushed_authorization_request'
]

/**
 * Revoking a grant must delete every artifact issued under it, across all of
 * these collections.
 */
export const GRANTABLE_COLLECTION_NAMES = [
  'access_token',
  'authorization_code',
  'refresh_token'
]

/**
 * Ending every session of an account must also delete every grant and token
 * issued to it, across all of these collections.
 */
export const ACCOUNT_COLLECTION_NAMES = [
  'session',
  'grant',
  ...GRANTABLE_COLLECTION_NAMES
]

const MONGO_DUPLICATE_KEY = 11000

/**
 * Whether an error is Mongo's duplicate-key rejection — exposed so callers
 * can react to uniqueness conflicts without knowing Mongo error codes
 * @param {unknown} err
 */
export function isDuplicateKeyError(err) {
  return (
    err instanceof Error && 'code' in err && err.code === MONGO_DUPLICATE_KEY
  )
}

/**
 * @type {Db}
 */
export let db

/**
 * @type {MongoClient}
 */
export let client

/**
 * Connects to mongo database
 * @param {Logger} logger
 */
export async function prepareDb(logger) {
  const mongoUri = config.get('mongo.uri')
  const databaseName = config.get('mongo.databaseName')

  logger.info('Setting up mongodb')

  client = await MongoClient.connect(mongoUri, {
    retryWrites: false,
    readPreference: 'primary',
    // The driver otherwise loads os with a dynamic import(), which fails in
    // jest's vm sandbox and leaves the handshake without client metadata
    runtimeAdapters: { os },
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- secureContext can be undefined in non-production
    ...(isSecureContextEnabled && secureContext && { secureContext })
  })

  db = client.db(databaseName)

  await createIndexes(db)

  logger.info(`Mongodb connected to ${databaseName}`)

  return db
}

/**
 * @param {Db} database
 */
async function hasOldIndexOnAccountsEmail(database) {
  const collections = await database
    .listCollections({ name: ACCOUNTS_COLLECTION_NAME }, { nameOnly: true })
    .toArray()

  if (collections.length === 0) {
    return false
  }

  const indexes = await database
    .collection(ACCOUNTS_COLLECTION_NAME)
    .listIndexes()
    .toArray()

  // Check if an index exists where the key is { email: 1 } and it doesn't have a partial filter expression
  return indexes.some((index) => {
    return (
      index.key?.email === 1 &&
      Object.keys(index.key).length === 1 &&
      index.unique === true &&
      !index.partialFilterExpression
    )
  })
}

/**
 * Creates the collection indexes (idempotent — createIndex is a no-op when
 * the index already exists). TTL indexes are GC only: expiry correctness is
 * enforced in-app because Mongo's TTL sweep is lazy and best-effort.
 * @param {Db} database
 */
export async function createIndexes(database) {
  if (await hasOldIndexOnAccountsEmail(database)) {
    await database.collection(ACCOUNTS_COLLECTION_NAME).dropIndex('email_1')
  }
  // Only active accounts need unique email addresses; deleted accounts may
  // retain their email address.
  await database.collection(ACCOUNTS_COLLECTION_NAME).createIndex(
    { email: 1 },
    {
      unique: true,
      partialFilterExpression: { status: 'active' }
    },
    undefined
  )

  await database
    .collection(OTPS_COLLECTION_NAME)
    .createIndex({ uid: 1, purpose: 1 }, { unique: true }, undefined)
  await database
    .collection(OTPS_COLLECTION_NAME)
    .createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }, undefined)

  await database
    .collection(OTP_LOCKOUTS_COLLECTION_NAME)
    .createIndex({ target: 1 }, { unique: true }, undefined)
  await database
    .collection(OTP_LOCKOUTS_COLLECTION_NAME)
    .createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }, undefined)

  // one record per test address and purpose, so a new code replaces the
  // earlier one for that purpose
  await database
    .collection(TEST_OTPS_COLLECTION_NAME)
    .createIndex({ target: 1, purpose: 1 }, { unique: true }, undefined)
  // expireAt is the expiry of the code itself, so Mongo deletes the plain
  // text when the code can no longer sign anyone in
  await database
    .collection(TEST_OTPS_COLLECTION_NAME)
    .createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }, undefined)

  for (const name of OIDC_COLLECTION_NAMES) {
    await database
      .collection(name)
      .createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }, undefined)
  }
  // oidc-provider payloads are stored under a `payload` field, so lookups by
  // uid/grantId target the nested keys
  // a session uid is generated per sign-in, so a collision is a fault worth
  // failing on rather than quietly storing twice
  await database
    .collection('session')
    .createIndex({ 'payload.uid': 1 }, { unique: true }, undefined)
  for (const name of GRANTABLE_COLLECTION_NAMES) {
    await database.collection(name).createIndex({ 'payload.grantId': 1 })
  }
  // ending every session of an account (account recovery) finds the
  // artifacts by account
  await Promise.all(
    ACCOUNT_COLLECTION_NAMES.map((name) =>
      database
        .collection(name)
        .createIndex({ 'payload.accountId': 1 }, {}, undefined)
    )
  )
}

/**
 * @import { Db } from 'mongodb'
 * @import { Logger } from 'pino'
 */
