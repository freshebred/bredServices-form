import { LayoutProps } from '@heyooo-inc/react-router'
import { FC, useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { helper } from '@heyform-inc/utils'


import LanguageSwitcher from './LanguageSwitcher'

export const AuthLayout: FC<LayoutProps> = ({ options, children }) => {
  const { t } = useTranslation()

  useEffect(() => {
    if (helper.isValid(options?.title)) {
      document.title = `${t(options!.title)} - BredForms`
    }
  }, [options, t])

  return (
    <div className="bg-[#fffdf8] text-[#102743] flex min-h-screen flex-col">
      <div className="border-b border-[#e6e1d3] bg-[#fffdf8] sticky top-0 flex items-center justify-between p-4">
        <a href="/" className="flex items-center gap-2" title="BredForms">
          <img src="/static/bredservices.png" alt="BredServices" className="h-8 w-auto rounded bg-[#fffdf8] px-1" />
        </a>

        <LanguageSwitcher />
      </div>

      <div className="flex flex-1 flex-col justify-center p-4 lg:p-12">{children}</div>
      <footer className="p-4 text-center text-sm"><a className="underline" href="https://github.com/freshebred/bredServices-form">BredForms source code</a></footer>
    </div>
  )
}
