import { auto } from '@electerm/manate/react'
import React, { useState, useEffect, useRef, lazy, Suspense } from 'react'
import {
  Button,
  ConfigProvider,
  Input,
  Space,
  Spin,
  Typography,
  theme as antdTheme
} from 'antd'
import {
  ArrowRightOutlined,
  Loading3QuartersOutlined
} from '@ant-design/icons'
import Main from '../electerm-react/components/main/main.jsx'
import { dismissLoading } from '../electerm-react/common/dismiss-loading.js'
import UiTheme from '../electerm-react/components/main/ui-theme'
import LoginSceneBoundary from './login-scene-boundary.tsx'
import type { LoginError } from '../web-components/web-store'
import { type LoginLanguage, type LoginMode, loginLang, loginText, setLoginLang } from './login-i18n'
import { defaultTheme, defaultThemeLight } from '../electerm-react/common/theme-defaults'
import './web-login.styl'

// Everything decorative about this screen - starfield, hero (and with it the
// 3D wordmark), language picker, footer - is one lazy chunk. It is only mounted
// once we know a password is actually wanted, so an instance that has none
// (ENABLE_AUTH off) goes from the auth check straight to the app without ever
// downloading the scene: no three.js, no .glb, no starfield canvas.
const LoginShell = lazy(() => import('./login-shell.tsx'))

interface ExtensionProps {
  lang: LoginLanguage
  text: ReturnType<typeof loginText>
  busy: boolean
  login: WebStore['login']
  url: Window['et']['url']
}

const ExtensionForm = lazy<React.ComponentType<ExtensionProps>>(async () => {
  const url = new URL(window.et.url('/api/login/form'), window.location.origin)
  const { createForm } = await import(/* @vite-ignore */ url.href)
  return { default: createForm({ React, Input, Button }) }
})

const themeKey = 'electermWebLoginTheme'

function readLoginTheme (): LoginMode {
  try {
    return window.localStorage.getItem(themeKey) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

function withLoginTheme (node: React.ReactNode, mode: LoginMode, startupTheme?: Record<string, string>) {
  const { config, antd } = loginThemes[mode]
  return (
    <ConfigProvider theme={antd}>
      <UiTheme themeConfig={startupTheme ? { ...config, ...startupTheme } : config} />
      {node}
    </ConfigProvider>
  )
}

function makeLoginTheme (config: Record<string, string>, algorithm: typeof antdTheme.defaultAlgorithm) {
  return {
    config,
    antd: {
      algorithm,
      token: {
        borderRadius: 3,
        colorPrimary: config.primary,
        colorBgBase: config.main,
        colorBgContainer: config['main-light'],
        colorError: config.error,
        colorInfo: config.info,
        colorSuccess: config.success,
        colorWarning: config.warn,
        colorTextBase: config.text,
        colorLink: config['text-light'],
        motion: false
      }
    }
  }
}

const loginThemes = {
  dark: makeLoginTheme(defaultTheme().uiThemeConfig, antdTheme.darkAlgorithm),
  light: makeLoginTheme(defaultThemeLight().uiThemeConfig, antdTheme.defaultAlgorithm)
}

// window.translate() would be en_us on this screen whatever the visitor reads
// (the user config, and with it the language, is not loaded until the password
// is accepted), so the form's own strings come from the same place as the
// scene's.
export default auto(function Login ({ store }: { store: WebStore }) {
  const [pass, setPass] = useState('')
  const [error, setError] = useState<LoginError | 'passwordRequired'>('')
  const [lang, setLang] = useState(loginLang)
  const [mode, setMode] = useState(readLoginTheme)
  const submitting = useRef(false)

  const t = loginText(lang)

  useEffect(() => {
    window.localStorage.removeItem('tokenElecterm')
    store.getConstants()
  }, [])

  const handleLangChange = (next: LoginLanguage) => {
    setLoginLang(next)
    setLang(next)
  }

  const toggleTheme = () => {
    const next = mode === 'dark' ? 'light' : 'dark'
    setMode(next)
    try {
      window.localStorage.setItem(themeKey, next)
    } catch {
      // Storage may be unavailable. Keep the choice for this visit.
    }
  }

  const handlePassChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPass(e.target.value)
    setError('')
  }

  const handleSubmit = async () => {
    if (!pass) {
      return setError('passwordRequired')
    } else if (submitting.current) {
      return
    }
    submitting.current = true
    setError('')
    try {
      const result = await store.login(pass)
      setError(typeof result === 'string' ? result : 'loginFailed')
    } finally {
      submitting.current = false
    }
  }

  // Shown while the auth check is in flight, and while the scene chunk is on
  // the wire. No hero/spinner-inside-a-page here: the point is that neither the
  // scene nor its chunk is referenced until we know we need it.
  const renderLoading = () => (
    <div className='login-loading' ref={dismissLoading}>
      <Loading3QuartersOutlined spin />
    </div>
  )

  // The form itself, kept separate from the scene around it: if the scene chunk
  // fails to load, this is what the fallback renders, so a password can still
  // be typed and the visitor is never stuck on a blank page.
  const renderForm = () => {
    const {
      logining,
      fetchingUser
    } = store

    if (store.hasLoginForm) {
      return (
        <LoginSceneBoundary fallback={<p role='alert'>{t.loadFailed} <Button onClick={() => window.location.reload()}>{t.retry}</Button></p>}>
          <Suspense fallback={renderLoading()}>
            <h2 className='login-form-title'>electerm-web</h2>
            <ExtensionForm
              lang={lang} text={t} busy={logining || fetchingUser}
              login={credentials => store.login(credentials)} url={window.et.url}
            />
          </Suspense>
        </LoginSceneBoundary>
      )
    }

    return (
      <>
        <h2 className='login-form-title'>electerm-web</h2>
        <div className='pd2x aligncenter'>
          <Space.Compact block>
            <Input.Password
              value={pass}
              aria-describedby={error ? 'login-error' : undefined}
              aria-invalid={error === 'passwordRequired' || error === 'incorrectPassword'}
              readOnly={logining || fetchingUser}
              onChange={handlePassChange}
              placeholder={t.password}
              onPressEnter={handleSubmit}
            />
            <Button
              aria-label={t.signIn}
              icon={<ArrowRightOutlined />}
              disabled={logining || fetchingUser}
              onClick={handleSubmit}
            />
          </Space.Compact>
          {error && (
            <div id='login-error' role='alert'>
              <Typography.Text type='danger'>{t[error]}</Typography.Text>
            </div>
          )}
        </div>

        <div>
          <Spin
            spinning={logining || fetchingUser}
          />
        </div>
      </>
    )
  }

  const renderLogin = () => {
    return (
      <LoginSceneBoundary fallback={<div className='login-plain'>{renderForm()}</div>}>
        <Suspense fallback={renderLoading()}>
          <LoginShell lang={lang} onLangChange={handleLangChange} mode={mode} onToggleTheme={toggleTheme}>
            {renderForm()}
          </LoginShell>
        </Suspense>
      </LoginSceneBoundary>
    )
  }

  if (!store.authChecked) {
    return withLoginTheme(renderLoading(), mode, window.et.startupTheme)
  } else if (!store.logined) {
    if (window.et.authEnabled && store.hasLoginForm !== undefined) {
      return withLoginTheme(renderLogin(), mode)
    }
    return withLoginTheme(
      <div className='login-plain'>
        <p role='alert'>{t.loadFailed}</p>
        <Button onClick={() => store.getConstants()} disabled={store.fetchingUser}>{t.retry}</Button>
      </div>, mode
    )
  }

  return (
    <Main
      store={store}
    />
  )
})
