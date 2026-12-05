import { BadRequestException, ServiceUnavailableException } from '@nestjs/common'
import { BredkeyClient } from '@bredkey/oidc-node'
import oidc from 'openid-client'

import { formatLocale } from './utils'

import { UserInfo } from './apple'

export interface OidcSocialLoginOptions {
  clientId: string
  clientSecret: string
  clientAuthMethod?: 'client_secret_basic' | 'client_secret_post' | 'bredkey'
  issuer: string
  redirectUrl: string
}

export interface OidcAuthorizationRequest {
  url: string
  transaction: {
    state?: string
    createdAt?: number
    codeVerifier: string
    nonce: string
  }
}

export function oidcIdentityKey(issuer: string, subject: string): string {
  return `${issuer}#${encodeURIComponent(subject)}`
}

export class OidcSocialLogin {
  private configurationPromise?: Promise<oidc.Configuration>

  private bredkey?: BredkeyClient

  constructor(private readonly options: OidcSocialLoginOptions) {
    if (options.clientAuthMethod === 'bredkey' && options.clientId) {
      this.bredkey = new BredkeyClient({
        issuer: options.issuer,
        clientId: options.clientId,
        redirectUri: options.redirectUrl
      })
    }
  }

  async getAuthRequest(state: string): Promise<OidcAuthorizationRequest> {
    if (this.bredkey) {
      const { url, transaction } = await this.bredkey.createAuthorizationRequest()
      // HeyForm has bound this random state to the browser's secure cookie in Redis.
      const redirect = new URL(url)
      redirect.searchParams.set('state', state)
      return { url: redirect.href, transaction: { ...transaction, state } }
    }
    const configuration = await this.getConfiguration()
    const codeVerifier = oidc.randomPKCECodeVerifier()
    const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier)
    const nonce = oidc.randomNonce()
    const url = oidc.buildAuthorizationUrl(configuration, {
      redirect_uri: this.options.redirectUrl,
      scope: 'openid profile email',
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256'
    })

    return {
      url: url.href,
      transaction: {
        codeVerifier,
        nonce
      }
    }
  }

  async getUserInfo(
    callbackParams: Record<string, unknown>,
    expectedState: string,
    transaction: OidcAuthorizationRequest['transaction']
  ): Promise<UserInfo> {
    const callbackUrl = new URL(this.options.redirectUrl)

    for (const [key, value] of Object.entries(callbackParams)) {
      if (typeof value === 'string') {
        callbackUrl.searchParams.append(key, value)
      }
    }

    if (!callbackUrl.searchParams.has('code')) {
      throw new BadRequestException('OIDC authorization response is missing a code')
    }

    if (this.bredkey) {
      if (!Number.isFinite(transaction.createdAt)) throw new BadRequestException('Invalid transaction')
      const { claims, tokens } = await this.bredkey.handleCallback(callbackUrl.href, transaction)
      const info = await this.bredkey.getUserInfo(tokens.access_token)
      if (info.sub !== claims.sub) throw new BadRequestException('Invalid UserInfo subject')
      return this.profile(this.options.issuer, claims.sub, claims, info)
    }

    const configuration = await this.getConfiguration()
    const tokens = await oidc.authorizationCodeGrant(configuration, callbackUrl, {
      pkceCodeVerifier: transaction.codeVerifier,
      expectedNonce: transaction.nonce,
      expectedState,
      idTokenExpected: true
    })
    const idTokenClaims = tokens.claims()
    const idClaims = (idTokenClaims || {}) as Record<string, unknown>
    const subject = typeof idClaims.sub === 'string' ? idClaims.sub : undefined

    if (!subject) {
      throw new BadRequestException('OIDC response is missing the subject claim')
    }

    let userInfo: Record<string, unknown> = {}

    if (configuration.serverMetadata().userinfo_endpoint && tokens.access_token) {
      userInfo = (await oidc.fetchUserInfo(configuration, tokens.access_token, subject)) as Record<
        string,
        unknown
      >
    }

    return this.profile(configuration.serverMetadata().issuer, subject, idClaims, userInfo)
  }

  private profile(issuer: string, subject: string, idClaims: Record<string, unknown>, userInfo: Record<string, unknown>): UserInfo {
    const claims = {
      ...idClaims,
      ...userInfo
    }
    const emailClaims = typeof userInfo.email === 'string' ? userInfo : idClaims
    const email =
      typeof emailClaims?.email === 'string' ? emailClaims.email.trim().toLowerCase() : undefined
    const providerName = this.firstString(claims.name, claims.opencloud_display_name)?.trim()
    const name = this.firstString(
      providerName,
      claims.preferred_username,
      email?.split('@')[0],
      subject
    )

    if (!issuer || !name) {
      throw new ServiceUnavailableException('OIDC provider returned incomplete user information')
    }

    return {
      openId: oidcIdentityKey(issuer, subject),
      issuer,
      subject,
      emailVerified: emailClaims?.email_verified === true,
      providerName,
      user: {
        email,
        name,
        avatar: typeof claims.picture === 'string' ? claims.picture : '',
        lang: formatLocale(typeof claims.locale === 'string' ? claims.locale : undefined)
      }
    }
  }

  private firstString(...values: unknown[]): string | undefined {
    return values.find(value => typeof value === 'string' && value.trim().length > 0) as
      | string
      | undefined
  }

  private getConfiguration(): Promise<oidc.Configuration> {
    if (!this.configurationPromise) {
      const clientAuthMethod = this.options.clientAuthMethod || 'client_secret_basic'
      const clientAuthentication =
        clientAuthMethod === 'client_secret_post'
          ? oidc.ClientSecretPost(this.options.clientSecret)
          : oidc.ClientSecretBasic(this.options.clientSecret)

      this.configurationPromise = oidc
        .discovery(
          new URL(this.options.issuer),
          this.options.clientId,
          {
            client_secret: this.options.clientSecret,
            token_endpoint_auth_method: clientAuthMethod
          },
          clientAuthentication
        )
        .catch(error => {
          this.configurationPromise = undefined
          throw error
        })
    }

    return this.configurationPromise
  }
}
