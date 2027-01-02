// The published renderer contains compiled JS/JSX. Describe the exports the
// web entry points consume here, outside the directory replaced by npm install.
declare module '*/electerm-react/store/store' {
  export class StateStore {
    height: number
    layout: string
    setLayout(layout: string): void
    configLoaded: boolean
    _config: WebConfig
    readonly config: WebConfig
    readonly uiThemeConfig: import('antd').ThemeConfig
    getUiThemeConfig(): Record<string, unknown>
    initApp(): Promise<void>
    initMcpHandler(): void
    updateConfig(patch: WebConfig): void
    storeAssign(updates: Record<string, unknown>): void
    setConfig(patch: WebConfig, version?: number): void
    onError(error: unknown): void
  }
}

declare module '*/electerm-react/common/fetch-from-server.js' {
  export function initWsCommon(): Promise<void>
}

declare module '*/electerm-react/common/constants/layout.js' {
  export const mobileBreakpoint: number
  export const settingPanelMobileBreakpoint: number
  export const splitMap: { c1: 'c1' }
}

declare module '*/electerm-react/common/constants' {
  export const logoPath2: string
  export const typeMap: { local: 'local' }
}

declare module '*/electerm-react/common/theme-defaults' {
  export function defaultTheme(): { uiThemeConfig: Record<string, string> }
  export const defaultThemeLight: typeof defaultTheme
}

declare module '*/electerm-react/common/dismiss-loading.js' {
  export function dismissLoading(): void
}

declare module '*/electerm-react/common/is-valid-path' {
  export default function isValidPath(path: string): boolean
}

declare module '*/electerm-react/common/resolve.js' {
  export function osResolve(path: string, name: string): string
}

declare module '*/electerm-react/components/common/message.jsx' {
  const message: { error(text: string): void, success(text: string): void }
  export default message
}

declare module '*/electerm-react/components/common/notification' {
  export const notification: Pick<typeof import('antd').notification, 'success' | 'error' | 'warning'>
}

declare module '*/electerm-react/components/electerm-remote/server-trust.jsx' {
  export const TrustedServers: React.ComponentType<{revision: number, hideIP: boolean}>
}

declare module '*/electerm-react/components/common/modal' {
  const Modal: typeof import('antd').Modal
  export default Modal
}

declare module '*/electerm-react/components/common/lazy-boundary' {
  const LazyBoundary: React.ComponentType<React.PropsWithChildren>
  export default LazyBoundary
}

declare module '*/electerm-react/components/main/error-wrapper' {
  const ErrorBoundary: React.ComponentType<React.PropsWithChildren>
  export default ErrorBoundary
}

declare module '*/electerm-react/components/main/main.jsx' {
  const Main: React.ComponentType<{store: WebStore}>
  export default Main
}

declare module '*/electerm-react/components/main/ui-theme' {
  const UiTheme: React.ComponentType<{themeConfig: Record<string, string>}>
  export default UiTheme
}

declare module '*/electerm-react/components/sftp/file-icon' {
  const FileIcon: React.ComponentType<{ file: DialogFile }>
  export default FileIcon
}

interface DialogHistory {
  read(): {path: string, item?: string}[]
  remember(path: string, item?: string): void
}

declare module '*/electerm-react/components/sftp/location-history.js' {
  export function createLocationHistory(key: string, limit: number): DialogHistory
}

declare module '*/electerm-react/components/sftp/address-bar' {
  const AddressBar: React.ComponentType<{
    type: 'local'
    localPath: string
    localPathTemp: string
    localShowHiddenFile: boolean
    loadingSftp: boolean
    history: DialogHistory
    navigate(type: string, path: string, item?: string): void
    toggleShowHiddenFile(): void
    goParent(): void
    gotoHome(): void
    onChange(e: React.ChangeEvent<HTMLInputElement>): void
    onGoto(type: string, event?: React.SyntheticEvent): void
  }>
  export default AddressBar
}

declare module '*/electerm-react/components/vnc/clipboard-sync.js' {
  interface Rfb {
    viewOnly: boolean
    sendKey(keysym: number, code: string, down?: boolean): void
    clipboardPasteFrom(text: string): void
  }
  export interface ClipboardOptions {
    read(): string
    write(text: string): void
    isMac?: boolean
    getRfb(): Rfb | null
  }
  export class VncClipboardSync {
    constructor(options: ClipboardOptions)
    last: string | null
    getRfb: ClipboardOptions['getRfb']
    detach(): void
    handleKeyDown(event: KeyboardEvent): void
    send(event?: MouseEvent): void
  }
}
