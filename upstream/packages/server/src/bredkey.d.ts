declare module '@bredkey/oidc-node' {
  interface Transaction {
    state: string
    nonce: string
    codeVerifier: string
    createdAt: number
  }
  export class BredkeyClient {
    constructor(options: {issuer: string; clientId: string; redirectUri: string})
    createAuthorizationRequest(options?: {scope?: string}): Promise<{url: string; transaction: Transaction}>
    handleCallback(callbackUrl: string, transaction: Partial<Transaction>): Promise<{
      claims: Record<string, unknown> & {sub: string; iss: string}
      tokens: {access_token: string}
    }>
    getUserInfo(accessToken: string): Promise<Record<string, unknown>>
  }
}
