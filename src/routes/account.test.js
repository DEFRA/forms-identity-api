import Hapi from '@hapi/hapi'

import accountRoutes from '~/src/routes/account.js'
import {
  deleteAccount,
  recordSignOut,
  updateEmail,
  updatePhone
} from '~/src/services/account-service.js'

jest.mock('~/src/services/account-service.js')

/** Builds a server with the static routes (services are module-mocked) */
async function buildServer() {
  const server = Hapi.server()
  server.route([...accountRoutes])
  await server.initialize()
  return server
}

describe('account routes', () => {
  it('POST /accounts/id/sign-out records the sign-out and answers 204', async () => {
    const server = await buildServer()

    const res = await server.inject({
      method: 'POST',
      url: '/accounts/acc-id/sign-out'
    })

    expect(res.statusCode).toBe(204)
    expect(recordSignOut).toHaveBeenCalledWith('acc-id')
  })

  it('PATCH /accounts/uid/id/email validates and delegates', async () => {
    jest.mocked(updateEmail).mockResolvedValueOnce({ status: 'valid' })

    const server = await buildServer()

    const res = await server.inject({
      method: 'PATCH',
      url: '/accounts/uid-1/acc-id/email'
    })

    expect(res.statusCode).toBe(200)
    expect(res.result).toEqual({ status: 'valid' })
    expect(updateEmail).toHaveBeenCalledWith('uid-1', 'acc-id', undefined)
  })

  it('PATCH /accounts/uid/id/email passes on the language', async () => {
    jest.mocked(updateEmail).mockResolvedValueOnce({ status: 'valid' })

    const server = await buildServer()

    const res = await server.inject({
      method: 'PATCH',
      url: '/accounts/uid-1/acc-id/email',
      payload: { language: 'cy' }
    })

    expect(res.statusCode).toBe(200)
    expect(updateEmail).toHaveBeenCalledWith('uid-1', 'acc-id', 'cy')
  })

  it('PATCH /accounts/uid/id/email refuses an unknown language', async () => {
    const server = await buildServer()

    const res = await server.inject({
      method: 'PATCH',
      url: '/accounts/uid-1/acc-id/email',
      payload: { language: 'fr' }
    })

    expect(res.statusCode).toBe(400)
    expect(updateEmail).not.toHaveBeenCalled()
  })

  it('PATCH /accounts/uid/id/phone validates and delegates', async () => {
    jest.mocked(updatePhone).mockResolvedValueOnce({ status: 'valid' })

    const server = await buildServer()

    const res = await server.inject({
      method: 'PATCH',
      url: '/accounts/uid-1/acc-id/phone',
      payload: { phone: '+447500123456' }
    })

    expect(res.statusCode).toBe(200)
    expect(res.result).toEqual({ status: 'valid' })
    expect(updatePhone).toHaveBeenCalledWith('uid-1', 'acc-id', '+447500123456')
  })

  it('PATCH /accounts/uid/id/phone rejects text that is not a telephone number with 400', async () => {
    const server = await buildServer()

    const res = await server.inject({
      method: 'PATCH',
      url: '/accounts/uid-1/acc-id/phone',
      payload: { phone: 'not a number' }
    })

    expect(res.statusCode).toBe(400)
    expect(updatePhone).not.toHaveBeenCalled()
  })

  it('PATCH /accounts/uid/id/phone passes an Ofcom fictional number to the service (its rule)', async () => {
    jest.mocked(updatePhone).mockResolvedValueOnce({ status: 'valid' })

    const server = await buildServer()

    const res = await server.inject({
      method: 'PATCH',
      url: '/accounts/uid-1/acc-id/phone',
      payload: { phone: '07700900000' }
    })

    expect(res.statusCode).toBe(200)
    expect(updatePhone).toHaveBeenCalledWith('uid-1', 'acc-id', '07700900000')
  })

  it('DELETE /accounts/uid/id delegates and returns a success message', async () => {
    jest.mocked(deleteAccount).mockResolvedValueOnce({ status: 'valid' })

    const server = await buildServer()

    const res = await server.inject({
      method: 'DELETE',
      url: '/accounts/uid-1/acc-id'
    })

    expect(res.statusCode).toBe(200)
    expect(res.result).toEqual({
      ok: true,
      message: 'Account acc-id deleted successfully'
    })
    expect(deleteAccount).toHaveBeenCalledWith('uid-1', 'acc-id')
  })

  it('DELETE /accounts/uid/id returns the service error response', async () => {
    jest
      .mocked(deleteAccount)
      .mockRejectedValueOnce(new Error('Account deletion failed'))

    const server = await buildServer()

    const res = await server.inject({
      method: 'DELETE',
      url: '/accounts/uid-1/acc-id'
    })

    expect(res.statusCode).toBe(500)
    expect(deleteAccount).toHaveBeenCalledWith('uid-1', 'acc-id')
  })
})
