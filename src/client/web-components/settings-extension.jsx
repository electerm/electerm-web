import React, { Component, lazy, Suspense, useState } from 'react'
import { auto } from 'manate/react'
import {
  Alert, Button, Card, Checkbox, ConfigProvider, Divider, Form,
  Input, InputNumber, Modal, Radio, Select, Space, Spin, Switch, Table, Tag,
  Typography, theme
} from 'antd'
import { settingPanelMobileBreakpoint } from '../electerm-react/common/constants'
import { SettingsHeader } from '../electerm-react/components/setting-panel/settings-layout'
import { useSettingsLocale } from '../electerm-react/components/setting-panel/settings-antd-locale'

const antd = Object.freeze({
  Alert,
  Button,
  Card,
  Checkbox,
  Divider,
  Form,
  Input,
  InputNumber,
  Modal,
  Radio,
  Select,
  Space,
  Spin,
  Switch,
  Table,
  Tag,
  Typography,
  theme
})

function localizedTitle (title, lang) {
  if (typeof title === 'string') return title
  const labels = new Map(Object.entries(title).map(([key, value]) => [key.toLowerCase().replaceAll('-', '_'), value]))
  const locale = (lang || 'en_us').toLowerCase().replaceAll('-', '_')
  return labels.get(locale) || labels.get(locale.split('_')[0]) || labels.get('en') || labels.get('en_us') || labels.values().next().value
}

export function getExtensionItems (pages = [], lang) {
  return pages.map(({ id, title }) => ({
    id: `extension:${id}`,
    extensionId: id,
    title: localizedTitle(title, lang)
  }))
}

class SettingsExtensionBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError () {
    return { failed: true }
  }

  componentDidCatch (error) {
    window.store.onError(error)
  }

  render () {
    return this.state.failed
      ? <Alert type='error' title={`${window.translate('error')} · ${this.props.title}`} />
      : this.props.children
  }
}

function ExtensionContent ({ Page, page, lang }) {
  const locale = useSettingsLocale(lang)
  const { token } = theme.useToken()
  return (
    <ConfigProvider locale={locale}>
      <Page id={page.extensionId} title={page.title} lang={lang} theme={token} url={window.et.url} />
    </ConfigProvider>
  )
}

export default auto(function SettingsExtension ({ page, lang, store }) {
  // Keep the lazy component above Suspense so its identity survives a retry.
  const [Page] = useState(() => lazy(async () => {
    const url = new URL(window.location.origin)
    url.pathname = window.et.url(`/api/settings-extensions/${encodeURIComponent(page.extensionId)}`)
    const { createPage } = await import(/* @vite-ignore */ url.href)
    const ExtensionPage = createPage({ React, antd })
    if (typeof ExtensionPage !== 'function') throw new Error('createPage must return a React component function or class')
    return { default: ExtensionPage }
  }))
  if (store.innerWidth <= settingPanelMobileBreakpoint && store.settingMobileView !== 'content') return null
  return (
    <div className='preferences'>
      <SettingsHeader title={page.title} />
      <SettingsExtensionBoundary title={page.title}>
        <Suspense fallback={<Spin />}>
          <ExtensionContent Page={Page} page={page} lang={lang} />
        </Suspense>
      </SettingsExtensionBoundary>
    </div>
  )
})
