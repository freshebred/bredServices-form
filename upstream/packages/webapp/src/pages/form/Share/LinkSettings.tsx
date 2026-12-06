import { IconTrash, IconUpload } from '@tabler/icons-react'
import { useRequest } from 'ahooks'
import { useMemo, useRef } from 'react'
import { Trans, useTranslation } from 'react-i18next'

import { FormService } from '@/services'
import { useParam } from '@/utils'
import { helper } from '@heyform-inc/utils'

import { Button, Image, ImagePicker, ImagePickerRef, Input, Tooltip } from '@/components'
import { useFormStore } from '@/store'

export default function LinkSettings() {
  const { t } = useTranslation()

  const { formId } = useParam()
  const { form, updateSettings } = useFormStore()
  const imagePickerRef = useRef<ImagePickerRef | null>(null)

  const { title, description } = useMemo(() => {
    return {
      title: form?.settings?.metaTitle ?? form?.name ?? '',
      description: form?.settings?.metaDescription ?? ''
    }
  }, [form])

  const { run } = useRequest(
    async (name: string, value?: string | null) => {
      const updates = {
        [name]: value
      }

      updateSettings(updates)
      await FormService.update(formId, updates)
    },
    {
      debounceWait: 300,
      manual: true,
      refreshDeps: [formId]
    }
  )

  function handleUpload() {
    imagePickerRef.current?.open()
  }

  return (
    <section id="settings">
      <div className="flex items-center gap-4">
        <h2 className="text-base/6 font-semibold">{t('form.share.settings.headline')}</h2>
      </div>
      <p className="text-secondary text-sm/6">{t('form.share.settings.subHeadline')}</p>

      <div className="mt-4 flex flex-col gap-4 sm:w-4/5 sm:flex-row sm:gap-10">
        <div className="w-full space-y-4 sm:w-96">
          <div className="space-y-1">
            <div>
              <label
                htmlFor="meta-title"
                className="select-none text-base/6 font-medium sm:text-sm/6"
              >
                {t('form.share.settings.title')}
              </label>
            </div>
            <Input
              id="meta-title"
              maxLength={70}
              value={title}
              onChange={value => run('metaTitle', value)}
            />
          </div>

          <div className="space-y-1">
            <div>
              <label
                htmlFor="meta-description"
                className="select-none text-base/6 font-medium sm:text-sm/6"
              >
                {t('form.share.settings.description')}
              </label>
            </div>
            <Input.TextArea
              id="meta-description"
              rows={6}
              maxLength={156}
              value={description}
              onChange={value => run('metaDescription', value)}
            />
          </div>
        </div>

        <div className="w-full sm:w-96">
          <div className="text-base/6 font-medium sm:text-sm/6">
            {t('form.share.settings.preview.headline')}
          </div>
          <div className="text-secondary text-sm">
            <Trans
              key="meta-preview"
              t={t}
              i18nKey="form.share.settings.preview.subHeadline"
              components={{
                a: (
                  <a
                    href="https://www.freecodecamp.org/news/what-is-open-graph-and-how-can-i-use-it-for-my-website/"
                    target="_blank"
                    rel="noreferrer"
                  />
                ),
                button: (
                  <Button.Link
                    className="text-primary !h-auto !p-0 !text-sm underline"
                    onClick={handleUpload}
                  />
                )
              }}
            />

            <div className="border-input mt-4 select-none rounded-lg border">
              {helper.isValid(form?.settings?.metaOGImageUrl) ? (
                <div className="group relative h-full w-full">
                  <Image
                    src={form!.settings!.metaOGImageUrl}
                    className="aspect-[1200/630] w-full rounded-lg"
                  />

                  <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-100 group-hover:opacity-100">
                    <div className="bg-foreground flex items-center gap-1 rounded-lg px-1.5 py-1">
                      <Tooltip label={t('components.change')}>
                        <Button.Link size="sm" iconOnly onClick={handleUpload}>
                          <IconUpload className="h-5 w-5" />
                        </Button.Link>
                      </Tooltip>
                      <Tooltip label={t('components.delete')}>
                        <Button.Link size="sm" iconOnly onClick={() => run('metaOGImageUrl', null)}>
                          <IconTrash className="h-5 w-5" />
                        </Button.Link>
                      </Tooltip>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="relative aspect-[1200/630] overflow-hidden rounded-lg bg-[#fff5ce] [container-type:inline-size]">
                  <img src="/static/bredforms-share-card.png" alt="" className="h-full w-full" />
                  <div className="absolute inset-x-[8%] top-[29%] text-[#392719]">
                    <div
                      dir="auto"
                      className="line-clamp-2 break-words text-[5.5cqw] font-bold leading-[1.12]"
                    >
                      {title.trim() || form?.name || 'BredForms'}
                    </div>
                    <div
                      dir="auto"
                      className="mt-[2cqw] line-clamp-2 break-words text-[3.1cqw] leading-[1.25]"
                    >
                      {description}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <ImagePicker
        ref={imagePickerRef}
        tabs={['image']}
        tabConfigs={{
          image: {
            title: t('form.share.settings.preview.uploadTitle'),
            description: t('form.share.settings.preview.uploadDescription')
          }
        }}
        onChange={value => run('metaOGImageUrl', value)}
      />
    </section>
  )
}
