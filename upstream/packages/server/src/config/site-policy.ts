import { ForbiddenException } from '@nestjs/common'
import type { Connection } from 'mongoose'

export type CreationPolicy = 'allowWorkspaces' | 'allowForms'
export interface SitePolicy {
  _id: string
  allowWorkspaces?: boolean
  allowForms?: boolean
}

export function sitePolicy(db: Connection) {
  return db.collection<SitePolicy>('bredforms_site_policy')
}

export async function checkCreation(db: Connection, key: CreationPolicy) {
  const settings = await sitePolicy(db).findOne({ _id: 'site' })
  if (settings?.[key] === false) {
    throw new ForbiddenException(
      key === 'allowForms'
        ? 'New forms are paused by the site administrator.'
        : 'New workspaces are paused by the site administrator.'
    )
  }
}
