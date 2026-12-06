import { FormStatusEnum } from '@heyform-inc/shared-types-enums'
import { Controller, Get, NotFoundException, Param, Res } from '@nestjs/common'
import type { Response } from 'express'
import { existsSync } from 'fs'
import { handlebars } from 'hbs'
import { resolve } from 'path'
import sharp from 'sharp'

import {
  APP_HOMEPAGE_URL,
  COOKIE_DOMAIN,
  ENABLE_GOOGLE_FONTS,
  GOOGLE_RECAPTCHA_KEY,
  ROOT_PATH,
  STATIC_DIR,
  STRIPE_PUBLISHABLE_KEY
} from '@environments'
import { FormService } from '@service'
import { isHttpUrl, isHttpsUrl } from '@utils'

const CARD_FILE = 'bredforms-share-card.png'
const CARD_FONT = resolve(ROOT_PATH, 'resources/share-card/Inter_18pt-Regular.ttf')
const TEXT_WIDTH = 1008

async function renderCardText(value: string, size: number, maxHeight: number, bold = false) {
  const textValue = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  const text = await sharp({
    text: {
      text: `<span foreground="#392719">${handlebars.escapeExpression(textValue || '\u00a0')}</span>`,
      font: `Inter 18pt ${bold ? 'Bold ' : ''}${size}`,
      fontfile: CARD_FONT,
      width: TEXT_WIDTH,
      rgba: true
    }
  })
    .png()
    .toBuffer({ resolveWithObject: true })

  if (text.info.width <= TEXT_WIDTH && text.info.height <= maxHeight) return text

  return sharp(text.data)
    .resize(TEXT_WIDTH, maxHeight, { fit: 'inside' })
    .toBuffer({ resolveWithObject: true })
}

@Controller()
export class FormController {
  constructor(private readonly formService: FormService) {}

  private async shareMetadata(formId: string) {
    const form = await this.formService.findById(formId)
    const settings = form?.settings
    if (
      !form ||
      form.status !== FormStatusEnum.NORMAL ||
      form.suspended ||
      settings?.active !== true ||
      settings.requirePassword
    ) {
      return
    }

    const customImage = settings.metaOGImageUrl
    const url = new URL(`/form/${encodeURIComponent(formId)}`, APP_HOMEPAGE_URL)

    return {
      title: settings.metaTitle?.trim() || form.name.trim() || 'BredForms',
      description: settings.metaDescription?.trim(),
      url: url.href,
      image:
        customImage && (isHttpUrl(customImage) || isHttpsUrl(customImage))
          ? customImage
          : `${url.href}/share-image.png`
    }
  }

  @Get('/form/:formId/share-image.png')
  async shareImage(@Param('formId') formId: string, @Res() res: Response) {
    const metadata = await this.shareMetadata(formId)
    if (!metadata) throw new NotFoundException()

    const title = await renderCardText(
      Array.from(metadata.title).slice(0, 120).join(''),
      66,
      140,
      true
    )
    const layers = [{ input: title.data, left: 96, top: 183 }]

    if (metadata.description) {
      const description = await renderCardText(
        Array.from(metadata.description).slice(0, 156).join(''),
        37,
        100
      )
      layers.push({ input: description.data, left: 96, top: 207 + title.info.height })
    }

    const deployedBackground = resolve(STATIC_DIR, CARD_FILE)
    const background = existsSync(deployedBackground)
      ? deployedBackground
      : resolve(ROOT_PATH, '../webapp/public/static', CARD_FILE)
    const image = await sharp(background).composite(layers).png().toBuffer()
    return res.set('Cache-Control', 'no-cache').type('png').send(image)
  }

  @Get('/form/:formId')
  async index(@Param('formId') formId: string, @Res() res: Response) {
    return res.render('index', {
      share: await this.shareMetadata(formId),
      heyform: {
        homepageURL: APP_HOMEPAGE_URL,
        websiteURL: APP_HOMEPAGE_URL,
        cookieDomain: COOKIE_DOMAIN,
        enableGoogleFonts: ENABLE_GOOGLE_FONTS,
        stripePublishableKey: STRIPE_PUBLISHABLE_KEY,
        googleRecaptchaKey: GOOGLE_RECAPTCHA_KEY
      }
    })
  }
}
