import { ExportOutlined } from '@ant-design/icons'

function localizedTitle (title: SettingsLink['title'], language?: string) {
  if (typeof title === 'string') return title
  const locale = (language || 'en_us').toLowerCase().replaceAll('-', '_')
  const labels = new Map(Object.entries(title).map(([key, value]) => [key.toLowerCase().replaceAll('-', '_'), value]))
  return labels.get(locale) || labels.get(locale.split('_')[0]) || labels.get('en') || labels.get('en_us') || labels.values().next().value
}

export default function SettingsExtensionLinks ({ links, language }: { links: SettingsLink[], language?: string }) {
  return links.map(({ id, title, path }) => (
    <a className='item-list-unit' key={id} href={window.et.url(path)} target='_blank' rel='noreferrer'>
      <ExportOutlined aria-hidden />
      <span className='list-item-title'>{localizedTitle(title, language)}</span>
    </a>
  ))
}
