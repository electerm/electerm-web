import { lazy, Suspense } from 'react'
import LazyBoundary from '../electerm-react/components/common/lazy-boundary'
import { loginText, type LoginLanguage } from './login-i18n'
import './login-hero.styl'

// Ported from electerm.org's hero section (src/views/parts/hero.pug +
// src/css/parts/hero.styl): brand stage, tagline, platform links and
// the version pill. Left out on purpose: the #hero-anim canvas (this page has
// its own starfield background), the ad/badge slots, and the CTA row - the
// point of this screen is the password field, so the hero does not compete
// with it for the click.
//
// The brand block is the only thing on this screen that logging in does not
// need, and by far the heaviest (three.js, the model, a WebGL context), so it
// arrives as its own chunk once the page is up.
const LoginLogo = lazy(() => import('./login-logo.tsx'))

const renderBrand = () => (
  <LazyBoundary>
    <Suspense fallback={<div className='login-logo' />}>
      <LoginLogo />
    </Suspense>
  </LazyBoundary>
)

const platforms = {
  windows: 'Windows',
  mac: 'macOS',
  linux: 'Linux',
  android: 'Android',
  harmony: 'HarmonyOS',
  ios: 'iOS'
}

function PlatformLinks ({ lang }: { lang: LoginLanguage }) {
  const t = loginText(lang)
  const home = lang === 'zh' ? 'https://electerm.org/zh-cn/' : 'https://electerm.org/'
  const icons = window.et.url('/platforms.svg')
  const details = [
    ['Windows 7', 'windows-win7'],
    ['macOS 10.15+', 'mac-old'],
    ['Ubuntu 18.04', 'linux-x86_64_legacy'],
    ['UOS', 'linux-x86_64_legacy'],
    [t.kylin, 'linux-x86_64_legacy'],
    [t.loongArch, 'linux-loong64'],
    ['RISC-V', 'linux-riscv64'],
    ['PowerPC', 'linux-ppc64le']
  ]

  return (
    <nav className='login-platforms' aria-label={t.dl}>
      <div className='login-platform-icons'>
        {Object.entries(platforms).map(([id, label]) => (
          <a key={id} href={home + '#' + id} target='_blank' rel='noreferrer noopener'>
            <svg width='28' height='28' aria-hidden='true'>
              <use href={icons + '#' + id} />
            </svg>
            {label}
          </a>
        ))}
      </div>
      <div className='login-platform-details'>
        {details.map(([label, id]) => (
          <a key={label} href={home + '#' + id} target='_blank' rel='noreferrer noopener'>{label}</a>
        ))}
      </div>
    </nav>
  )
}

export default function LoginHero (props: { lang: LoginLanguage }) {
  const t = loginText(props.lang)
  const version = window.et.version

  return (
    <section className='login-hero'>
      <div className='login-hero-inner'>
        <div className='login-hero-brand'>{renderBrand()}</div>
        {/* the wordmark image carries the title visually - same as electerm.org */}
        <h1 className='login-hero-title'>{t.heroTitle}</h1>
        <p className='login-hero-tagline'>{t.heroTagline}</p>
        <PlatformLinks lang={props.lang} />
        <div className='login-hero-version'>
          <span className='login-hero-dot' />
          <span>{t.version} {version}</span>
        </div>
      </div>
    </section>
  )
}
