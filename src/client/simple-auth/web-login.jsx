import { auto } from 'manate/react'
import { useState, useEffect, useRef, lazy, Suspense } from 'react'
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
import UiTheme from '../electerm-react/components/main/ui-theme'
import LoginSceneBoundary from './login-scene-boundary.jsx'
import { loginLang, loginText, setLoginLang } from './login-i18n'
import { defaultTheme, defaultThemeLight } from '../electerm-react/common/theme-defaults'
import './web-login.styl'

// Everything decorative about this screen - starfield, hero (and with it the
// 3D wordmark), language picker, footer - is one lazy chunk. It is only mounted
// once we know a password is actually wanted, so an instance that has none
// (ENABLE_AUTH off) goes from the auth check straight to the app without ever
// downloading the scene: no three.js, no .glb, no starfield canvas.
const LoginShell = lazy(() => import('./login-shell.jsx'))

const themeKey = 'electermWebLoginTheme'

function readLoginTheme () {
  try {
    return window.localStorage.getItem(themeKey) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

function withLoginTheme (node, mode) {
  const { config, antd } = loginThemes[mode]
  return (
    <ConfigProvider theme={antd}>
      <UiTheme themeConfig={config} />
      {node}
    </ConfigProvider>
  )
}

function makeLoginTheme (config, algorithm) {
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
export default auto(function Login ({ store }) {
  const [pass, setPass] = useState('')
  const [error, setError] = useState('')
  const [captcha, setCaptcha] = useState(null)
  const [captchaAnswer, setCaptchaAnswer] = useState('')
  const [captchaLoading, setCaptchaLoading] = useState(false)
  const [pending, setPending] = useState(null)
  const [emailCode, setEmailCode] = useState('')
  const [totpCode, setTotpCode] = useState('')
  const captchaEnabled = window.et.captchaType && window.et.captchaType !== 'none'
  const [lang, setLang] = useState(loginLang)
  const [mode, setMode] = useState(readLoginTheme)
  const submitting = useRef(false)

  const t = loginText(lang)

  useEffect(() => {
    window.localStorage.removeItem('tokenElecterm')
    store.getConstants()
  }, [])

  const handleLangChange = (next) => {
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

  const handlePassChange = e => {
    setPass(e.target.value)
    setError('')
  }

  const refreshCaptcha = async () => {
    if (!captchaEnabled) return
    setCaptchaLoading(true)
    setCaptcha(null)
    setCaptchaAnswer('')
    try {
      const response = await window.fetch(window.et.url('/api/login-captcha'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      })
      if (!response.ok) throw new Error('CAPTCHA')
      const data = await response.json()
      setCaptcha(data)
      setCaptchaAnswer(data.type === 'slider' ? 0 : '')
    } catch {
      setError('captchaUnavailable')
    } finally {
      setCaptchaLoading(false)
    }
  }

  useEffect(() => {
    if (store.authChecked && !store.logined && window.et.authEnabled && captchaEnabled) refreshCaptcha()
  }, [store.authChecked, store.logined])

  const restart = () => {
    setPending(null)
    setPass('')
    setEmailCode('')
    setTotpCode('')
    setError('')
    refreshCaptcha()
  }

  const handleSubmit = async () => {
    if (!pending && !pass) {
      return setError('passwordRequired')
    } else if (submitting.current) {
      return
    }
    if (!pending && captchaEnabled && (!captcha || captchaAnswer === '' || captchaLoading)) {
      return setError('captchaRequired')
    }
    submitting.current = true
    setError('')
    try {
      const result = await store.login(pending
        ? { challengeId: pending.challengeId, emailCode, totpCode }
        : { password: pass, captchaId: captcha?.id, captchaAnswer })
      if (result && typeof result === 'object') {
        setPending(result)
        setPass('')
        setCaptcha(null)
        setCaptchaAnswer('')
      } else if (result) {
        setError(result === 'incorrectPassword' && (pending || captchaEnabled) ? 'incorrectVerification' : result)
        if (!pending) refreshCaptcha()
      }
    } finally {
      submitting.current = false
    }
  }

  // Shown while the auth check is in flight, and while the scene chunk is on
  // the wire. No hero/spinner-inside-a-page here: the point is that neither the
  // scene nor its chunk is referenced until we know we need it.
  const renderLoading = () => (
    <div className='login-loading'>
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

    return (
      <>
        <h2 className='login-form-title'>electerm-web</h2>
        <div className='pd2x aligncenter'>
          {pending
            ? (
              <div className='login-verification'>
                {pending.email && (
                  <Input aria-label={t.emailCode} placeholder={t.emailCode} value={emailCode} inputMode='numeric' autoComplete='one-time-code' maxLength={6} onChange={e => setEmailCode(e.target.value)} onPressEnter={handleSubmit} />
                )}
                {pending.totp && (
                  <Input aria-label={t.totpCode} placeholder={t.totpCode} value={totpCode} inputMode='numeric' autoComplete='one-time-code' maxLength={6} onChange={e => setTotpCode(e.target.value)} onPressEnter={handleSubmit} />
                )}
                <Button type='primary' block disabled={logining || fetchingUser || (pending.email && !/^\d{6}$/.test(emailCode)) || (pending.totp && !/^\d{6}$/.test(totpCode))} onClick={handleSubmit}>{t.signIn}</Button>
                <Button type='link' disabled={logining} onClick={restart}>{t.backToLogin}</Button>
              </div>
              )
            : (
              <>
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
                    disabled={logining || fetchingUser || (captchaEnabled && (!captcha || captchaLoading))}
                    onClick={handleSubmit}
                  />
                </Space.Compact>
                {captchaEnabled && (
                  <div className='login-verification'>
                    {captcha?.type === 'image' && (
                      <>
                        <img className='login-captcha-image' src={captcha.image} alt={t.captchaLabel} />
                        <Input aria-label={t.captchaLabel} placeholder={t.captchaLabel} value={captchaAnswer} autoComplete='off' maxLength={5} onChange={e => setCaptchaAnswer(e.target.value)} onPressEnter={handleSubmit} />
                      </>
                    )}
                    {captcha?.type === 'slider' && (
                      <>
                        <div className='login-captcha-puzzle' style={{ aspectRatio: captcha.width / captcha.height }}>
                          <img src={captcha.image} alt={t.sliderLabel} />
                          <img className='login-captcha-piece' src={captcha.piece} alt='' style={{ left: (100 * Number(captchaAnswer) / captcha.width) + '%', top: (100 * captcha.top / captcha.height) + '%', width: (100 * captcha.pieceWidth / captcha.width) + '%' }} />
                        </div>
                        <input type='range' aria-label={t.sliderLabel} min={0} max={captcha.width - captcha.pieceWidth} value={captchaAnswer} onChange={e => setCaptchaAnswer(Number(e.target.value))} />
                      </>
                    )}
                    <Button block disabled={captchaLoading || logining} onClick={refreshCaptcha}>{t.refreshCaptcha}</Button>
                  </div>
                )}
              </>
              )}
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
    return withLoginTheme(renderLoading(), mode)
  } else if (!store.logined) {
    if (window.et.authEnabled) return withLoginTheme(renderLogin(), mode)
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
