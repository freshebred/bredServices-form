import { FormStatusEnum } from '@heyform-inc/shared-types-enums'
import assert from 'assert/strict'
import type { Response } from 'express'
import { readFileSync } from 'fs'
import { handlebars } from 'hbs'
import sharp from 'sharp'

import { FormController } from '../src/controller/form.controller'
import type { FormService } from '../src/service/form.service'

async function run() {
  const form = {
    name: 'Website Project Intake',
    status: FormStatusEnum.NORMAL,
    suspended: false,
    settings: {
      active: true,
      requirePassword: false,
      metaTitle: 'Website Intake <Design & Build>',
      metaDescription: 'Tell us about your project.',
      metaOGImageUrl: ''
    }
  }
  const secondForm = {
    ...form,
    name: 'Customer Feedback',
    settings: { active: true }
  }
  const forms = new Map([
    ['Form1234', form],
    ['Form5678', secondForm]
  ])
  const controller = new FormController({
    findById: async (id: string) => forms.get(id) ?? null
  } as unknown as FormService)
  const render = handlebars.compile(readFileSync('view/index.html', 'utf8'))
  handlebars.registerHelper('json', JSON.stringify)
  const res = {
    render: (_template: string, options: unknown) => render(options),
    set: () => res,
    type: () => res,
    send: (image: Buffer) => image
  } as unknown as Response

  const html = String(await controller.index('Form1234', res))
  assert.match(html, /og:title" content="Website Intake &lt;Design &amp; Build&gt;"/)
  assert.match(html, /og:description" content="Tell us about your project\."/)
  assert.match(html, /og:image" content="[^"]+\/form\/Form1234\/share-image\.png"/)

  const secondHtml = String(await controller.index('Form5678', res))
  assert.match(secondHtml, /og:title" content="Customer Feedback"/)
  assert.match(secondHtml, /og:image" content="[^"]+\/form\/Form5678\/share-image\.png"/)

  const { format, width, height } = await sharp(
    (await controller.shareImage('Form1234', res)) as unknown as Buffer
  ).metadata()
  assert.deepEqual({ format, width, height }, { format: 'png', width: 1200, height: 630 })

  form.settings.metaOGImageUrl = 'https://example.test/custom.png'
  assert.match(
    String(await controller.index('Form1234', res)),
    /og:image" content="https:\/\/example\.test\/custom\.png"/
  )

  for (const blockSharing of [
    () => {
      form.settings.requirePassword = true
    },
    () => {
      form.suspended = true
    },
    () => {
      form.settings.active = false
    },
    () => {
      form.status = FormStatusEnum.TRASH
    }
  ]) {
    blockSharing()
    assert.doesNotMatch(String(await controller.index('Form1234', res)), /property="og:/)
    await assert.rejects(controller.shareImage('Form1234', res), /Not Found/)
    form.settings.requirePassword = false
    form.suspended = false
    form.settings.active = true
    form.status = FormStatusEnum.NORMAL
  }
  assert.doesNotMatch(String(await controller.index('Missing0', res)), /property="og:/)
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
