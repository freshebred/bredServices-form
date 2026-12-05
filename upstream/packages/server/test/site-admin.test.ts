import assert from 'assert/strict'

import { checkCreation } from '../src/config/site-policy'
import { SiteAdminController } from '../src/controller/site-admin.controller'
import { FormService } from '../src/service/form.service'

async function run() {
  const origin = 'https://form-admin.services.hgphnm.com'
  const cookie = '__Host-bf-admin-session'
  const loginCookie = '__Host-bf-admin-login'
  process.env.BREDFORMS_ADMIN_SUB = 'test-owner'
  process.env.BREDFORMS_ADMIN_CLIENT_ID = 'test-client'
  const store = new Map<string, string>()
  const redis = {
    set: async ({ key, value }) => store.set(key, value),
    get: async key => store.get(key),
    del: async key => store.delete(key),
    getdel: async key => {
      const value = store.get(key)
      store.delete(key)
      return value
    }
  }
  const policy: any = {}
  const form = {
    id: 'test',
    teamId: 'team',
    projectId: 'proj',
    memberId: 'user',
    settings: { active: true },
    fields: [{ title: 'private' }],
    suspended: false
  }
  const db: any = {
    collection: (name: string) => ({
      findOne: async () => policy,
      updateOne: async (filter, update) => {
        Object.assign(name === 'formmodels' ? form : policy, update.$set)
        return { matchedCount: 1 }
      }
    })
  }
  const admin = new SiteAdminController(db, redis as any)
  let subject = 'other'
  ;(admin as any).client = () => ({
    createAuthorizationRequest: async () => ({
      url: 'https://auth.services.hgphnm.com/auth',
      transaction: { state: 'random' }
    }),
    handleCallback: async () => ({
      claims: { iss: 'https://auth.services.hgphnm.com', sub: subject }
    })
  })
  const headers = { host: new URL(origin).host, origin }
  const cookies: any = {}
  const req: any = {
    get: k => headers[k],
    cookies,
    query: {},
    originalUrl: '/admin/callback',
    method: 'GET'
  }
  const res: any = {
    set: values => {
      assert.equal(values['Referrer-Policy'], 'same-origin')
      return res
    },
    redirect: () => res,
    render: () => res,
    cookie: (k, v) => {
      cookies[k] = v
      return res
    },
    clearCookie: k => {
      delete cookies[k]
      return res
    }
  }
  await admin.login(req, res)
  await assert.rejects(admin.finish(req, res), /Forbidden/)
  assert.equal(cookies[cookie], undefined)
  subject = 'test-owner'
  await admin.login(req, res)
  const old = cookies[loginCookie]
  await admin.finish(req, res)
  cookies[loginCookie] = old
  await assert.rejects(admin.finish(req, res), /Forbidden/)
  req.method = 'POST'
  req.body = { action: 'suspend', id: 'test', value: 'true' }
  headers.origin = 'https://form.services.hgphnm.com'
  await assert.rejects(admin.action(req, res), /Forbidden/)
  headers.origin = origin
  await admin.action(req, res)
  assert.equal(form.suspended, true)
  const publicForm = await FormService.prototype.findPublicForm.call(
    { findById: async () => form },
    'test'
  )
  assert.deepEqual(publicForm.fields, [])
  assert.equal(publicForm.settings.active, false)
  req.body.value = 'false'
  await admin.action(req, res)
  assert.equal(form.suspended, false)
  assert.equal(form.settings.active, true)
  for (const action of ['allowForms', 'allowWorkspaces'] as const) {
    req.body = { action, value: 'false' }
    await admin.action(req, res)
    await assert.rejects(checkCreation(db, action), /paused/)
    req.body.value = 'true'
    await admin.action(req, res)
    await checkCreation(db, action)
  }
  req.body = { action: 'logout' }
  await admin.action(req, res)
  req.body = { action: 'suspend', id: 'test', value: 'true' }
  await assert.rejects(admin.action(req, res), /Forbidden/)
  delete process.env.BREDFORMS_ADMIN_SUB
  await assert.rejects(admin.login(req, res), /Not Found/)
}
run().catch(e => {
  console.error(e)
  process.exitCode = 1
})
