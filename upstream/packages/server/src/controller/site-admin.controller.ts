import { BredkeyClient } from '@bredkey/oidc-node'
import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Post,
  Req,
  Res
} from '@nestjs/common'
import { InjectConnection } from '@nestjs/mongoose'
import { createHash, randomBytes } from 'crypto'
import type { Request, Response } from 'express'
import { Connection, Types } from 'mongoose'

import { sitePolicy } from '../config/site-policy'
import { RedisService } from '@service'

const origin = 'https://form-admin.services.hgphnm.com'
const issuer = 'https://auth.services.hgphnm.com'
const callback = origin + '/admin/callback'
const transactionCookie = '__Host-bf-admin-login'
const sessionCookie = '__Host-bf-admin-session'
const secureCookie = { path: '/', secure: true, httpOnly: true, sameSite: 'lax' as const }
const nonce = () => randomBytes(32).toString('base64url')
function key(kind: string, value: string) {
  return 'site-admin:' + kind + ':' + createHash('sha256').update(value).digest('hex')
}

@Controller('admin')
export class SiteAdminController {
  constructor(
    @InjectConnection() private readonly db: Connection,
    private readonly redis: RedisService
  ) {}

  private checkHost(req: Request, res: Response) {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy':
        "default-src 'none'; img-src 'self'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
    })
    if (
      'https://' + req.get('host') !== origin ||
      !process.env.BREDFORMS_ADMIN_SUB ||
      !process.env.BREDFORMS_ADMIN_CLIENT_ID
    )
      throw new NotFoundException()
    if (
      (req.get('origin') && req.get('origin') !== origin) ||
      (req.method === 'POST' && req.get('origin') !== origin)
    )
      throw new ForbiddenException()
  }

  private client() {
    return new BredkeyClient({
      issuer,
      clientId: process.env.BREDFORMS_ADMIN_CLIENT_ID,
      redirectUri: callback
    })
  }

  private async signedIn(req: Request) {
    const cookie = req.cookies?.[sessionCookie]
    return (
      typeof cookie === 'string' &&
      /^[\w-]{43}$/.test(cookie) &&
      (await this.redis.get(key('session', cookie))) === process.env.BREDFORMS_ADMIN_SUB
    )
  }

  @Get('login')
  async login(@Req() req: Request, @Res() res: Response) {
    this.checkHost(req, res)
    const { url, transaction } = await this.client().createAuthorizationRequest({ scope: 'openid' })
    const browser = nonce()
    await this.redis.set({
      key: key('login', browser),
      value: JSON.stringify(transaction),
      duration: '10m'
    })
    res.cookie(transactionCookie, browser, { ...secureCookie, maxAge: 600000 }).redirect(url)
  }

  @Get('callback')
  async finish(@Req() req: Request, @Res() res: Response) {
    this.checkHost(req, res)
    const browser = req.cookies?.[transactionCookie]
    res.clearCookie(transactionCookie, secureCookie)
    if (typeof browser !== 'string' || !/^[\w-]{43}$/.test(browser)) throw new ForbiddenException()
    const tx = await this.redis.getdel(key('login', browser))
    if (!tx) throw new ForbiddenException()
    let claims
    try {
      const url = new URL(callback)
      url.search = new URL(req.originalUrl, origin).search
      ;({ claims } = await this.client().handleCallback(url.href, JSON.parse(tx)))
    } catch {
      throw new ForbiddenException('Bredkey verification failed')
    }
    if (claims.iss !== issuer || claims.sub !== process.env.BREDFORMS_ADMIN_SUB)
      throw new ForbiddenException()
    const session = nonce()
    await this.redis.set({ key: key('session', session), value: claims.sub, duration: '1h' })
    res.cookie(sessionCookie, session, { ...secureCookie, sameSite: 'strict', maxAge: 3600000 })
    res.redirect(303, '/admin')
  }

  @Get()
  async panel(@Req() req: Request, @Res() res: Response) {
    if (req.get('host') === 'form.services.hgphnm.com') return res.redirect(302, origin + '/admin')
    this.checkHost(req, res)
    if (!(await this.signedIn(req))) return res.render('site-admin', { login: true })
    const tabs = ['forms', 'workspaces', 'users', 'settings']
    const tab = String(req.query.tab || 'forms')
    const page = Number(req.query.page || 1)
    if (!tabs.includes(tab) || !Number.isSafeInteger(page) || page < 1 || page > 1000000)
      throw new BadRequestException()
    const names = { forms: 'formmodels', workspaces: 'teammodels', users: 'usermodels' }
    const navigation = tabs.map(id => ({
      id,
      label: id[0].toUpperCase() + id.slice(1),
      current: id === tab
    }))
    if (tab === 'settings') {
      const settings = await sitePolicy(this.db).findOne({ _id: 'site' })
      return res.render('site-admin', {
        navigation,
        settings: true,
        title: 'Global settings',
        policies: [
          {
            key: 'allowWorkspaces',
            label: 'New workspaces',
            allowed: settings?.allowWorkspaces !== false
          },
          { key: 'allowForms', label: 'New forms', allowed: settings?.allowForms !== false }
        ]
      })
    }
    const collection = this.db.collection(names[tab])
    const projection =
      tab === 'forms'
        ? { name: 1, teamId: 1, suspended: 1, 'settings.active': 1, status: 1 }
        : tab === 'users'
          ? { name: 1, email: 1 }
          : { name: 1, ownerId: 1 }
    const count = await collection.countDocuments({})
    const records = await collection
      .find({}, { projection })
      .sort({ _id: 1 })
      .skip((page - 1) * 30)
      .limit(30)
      .toArray()
    const teams =
      tab === 'forms'
        ? await this.db
            .collection<{ _id: string; name: string }>('teammodels')
            .find({ _id: { $in: records.map(r => r.teamId) } }, { projection: { name: 1 } })
            .toArray()
        : []
    const owners =
      tab === 'workspaces'
        ? await this.db
            .collection('usermodels')
            .find(
              {
                _id: {
                  $in: records
                    .filter(r => Types.ObjectId.isValid(r.ownerId))
                    .map(r => new Types.ObjectId(r.ownerId))
                }
              },
              { projection: { name: 1 } }
            )
            .toArray()
        : []
    const rows = records.map(r => ({
      id: String(r._id),
      name: r.name,
      forms: tab === 'forms',
      suspended: r.suspended === true,
      detail:
        tab === 'users'
          ? r.email
          : tab === 'workspaces'
            ? owners.find(u => String(u._id) === r.ownerId)?.name || r.ownerId
            : teams.find(t => t._id === r.teamId)?.name || r.teamId,
      status: r.suspended
        ? 'Offline'
        : r.status === 2
          ? 'In trash'
          : r.settings?.active
            ? 'Open'
            : 'Closed'
    }))
    res.render('site-admin', {
      navigation,
      tab,
      title: navigation.find(n => n.current).label,
      count,
      rows,
      detailLabel: tab === 'users' ? 'Email' : tab === 'workspaces' ? 'Owner' : 'Workspace',
      forms: tab === 'forms',
      page,
      previous: page > 1 ? page - 1 : null,
      next: page * 30 < count ? page + 1 : null
    })
  }

  @Post('action')
  async action(@Req() req: Request, @Res() res: Response) {
    this.checkHost(req, res)
    if (!(await this.signedIn(req))) throw new ForbiddenException()
    const { action, id, value } = req.body || {}
    if (action === 'logout') {
      await this.redis.del(key('session', req.cookies[sessionCookie]))
      res.clearCookie(sessionCookie, secureCookie).redirect(303, '/admin')
      return
    }
    if (value !== 'true' && value !== 'false') throw new BadRequestException()
    const enabled = value === 'true'
    if (action === 'suspend' && typeof id === 'string' && /^[\w-]{1,128}$/.test(id)) {
      const result = await this.db
        .collection<{ _id: string; suspended: boolean }>('formmodels')
        .updateOne({ _id: id }, { $set: { suspended: enabled } })
      if (!result.matchedCount) throw new NotFoundException()
      const page = Number(req.body.page || 1)
      res.redirect(
        303,
        '/admin?tab=forms&page=' + (Number.isSafeInteger(page) && page > 0 ? page : 1)
      )
    } else if (action === 'allowForms' || action === 'allowWorkspaces') {
      await sitePolicy(this.db).updateOne(
        { _id: 'site' },
        { $set: { [action]: enabled } },
        { upsert: true }
      )
      res.redirect(303, '/admin?tab=settings')
    } else throw new BadRequestException()
  }
}
