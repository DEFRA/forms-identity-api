import os from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'

import { MongoClient } from 'mongodb'
import { MongoMemoryServer } from 'mongodb-memory-server'

import { config } from '~/src/config/index.js'
import { client, prepareDb } from '~/src/mongo.js'

const REPLICA_SET_NAME = 'testset'

/**
 * The driver otherwise loads `os` with a dynamic import(), which jest's vm
 * sandbox rejects: the handshake then carries no client metadata and mongod
 * refuses the connection. Every client opened under jest needs this.
 * @satisfies {MongoClientOptions}
 */
const CLIENT_OPTIONS = { runtimeAdapters: { os } }

/**
 * Booting mongod can include downloading the binary on a cold cache, which is
 * far slower than jest's default timeout allows for.
 */
export const MONGO_BOOT_TIMEOUT_MS = 180_000

/**
 * Boots an in-memory single-node replica set and points the app config at it,
 * so integration suites exercise transaction semantics as well as genuine
 * Mongo behavior. Callers own the lifecycle — stop() it in afterAll,
 * alongside closing the app's Mongo client.
 *
 * The mongod version comes from config.mongodbMemoryServer.version in
 * package.json, which mongodb-memory-server reads itself. The platform runs
 * MongoDB 6.0 (see the CDP compose files), so integration tests exercise the
 * same major version. CI reads the same value to choose the mongo image it
 * copies the binary from, so there is only one place to change it.
 *
 * MongoMemoryReplSet is not used because it initiates the replica set with a
 * client of its own, which cannot be given CLIENT_OPTIONS
 */
export async function startMongoMemoryReplSet() {
  // WiredTiger, as in production: the default in-memory engine does not
  // support the snapshot reads that transactions use
  const mongod = await MongoMemoryServer.create({
    instance: { replSet: REPLICA_SET_NAME, storageEngine: 'wiredTiger' }
  })
  // create() resolves once mongod is running, so instanceInfo is set
  const { instance, port } =
    /** @type {NonNullable<MongoMemoryServer['instanceInfo']>} */ (
      mongod.instanceInfo
    )
  // used by the client memory-server opens to shut mongod down in stop()
  instance.extraConnectionOptions = CLIENT_OPTIONS

  const host = `127.0.0.1:${port}`
  await initiateReplicaSet(host)

  config.set('mongo.uri', `mongodb://${host}/?replicaSet=${REPLICA_SET_NAME}`)

  return mongod
}

/**
 * Makes the mongod a single-member replica set and waits for it to be
 * elected primary, so transactions can run against it
 * @param {string} host
 */
async function initiateReplicaSet(host) {
  const admin = await MongoClient.connect(`mongodb://${host}/admin`, {
    ...CLIENT_OPTIONS,
    directConnection: true
  })

  try {
    await admin.db('admin').command({
      replSetInitiate: {
        _id: REPLICA_SET_NAME,
        members: [{ _id: 0, host }],
        settings: { electionTimeoutMillis: 500 }
      }
    })

    while (!(await admin.db('admin').command({ hello: 1 })).isWritablePrimary) {
      await sleep(100)
    }
  } finally {
    await admin.close()
  }
}

/**
 * Registers suite lifecycle hooks for integration tests that talk to the
 * database directly (no HTTP server): boots an in-memory replica set, runs
 * prepareDb so the real startup indexes exist, and tears both down after
 * the suite
 */
export function setupIntegrationDb() {
  /** @type {MongoMemoryServer} */
  let mongod

  beforeAll(async () => {
    mongod = await startMongoMemoryReplSet()
    await prepareDb(/** @type {never} */ ({ info: () => undefined }))
  }, MONGO_BOOT_TIMEOUT_MS)

  afterAll(async () => {
    await client.close()
    await mongod.stop()
  })
}

/**
 * @import { MongoClientOptions } from 'mongodb'
 */
