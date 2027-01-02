/**
 * file/folder select dialog component
 */

import { Component } from 'react'
import {
  Spin,
  Pagination,
  Button,
  Input,
  ConfigProvider
} from 'antd'
import { SaveOutlined, UploadOutlined, DownloadOutlined } from '@ant-design/icons'
import Modal from '../electerm-react/components/common/modal'
import { notification } from '../electerm-react/components/common/notification'
import FileItem from './file-item'
import { createLocationHistory } from '../electerm-react/components/sftp/location-history.js'
import AddressBar from '../electerm-react/components/sftp/address-bar'
import isValidPath from '../electerm-react/common/is-valid-path'
import {
  typeMap
} from '../electerm-react/common/constants'
import { osResolve as resolve } from '../electerm-react/common/resolve.js'
import './file-select-dialog.styl'

const s = window.translate

interface DialogState {
  opts: DialogOptions | null
  isSaveDialog: boolean
  saveFileName: string
  loading: boolean
  page: number
  pageSize: number
  localShowHiddenFile: boolean
  fileSelected: DialogFile | null
  selectedFiles: DialogFile[]
  lastClickedIndex: number | null
  list: DialogFile[]
  localPathTemp: string
  localPath: string
}

export default class FileSelectDialog extends Component<object, DialogState> {
  lsKey = 'dialog-start-path'
  history = createLocationHistory('dialog-path-history', 30)
  fileInputRef: HTMLInputElement | null = null
  listing = 0

  constructor (props: object) {
    super(props)
    const p = window.localStorage.getItem(this.lsKey) || window.et.home || window.pre.home || ''
    this.state = {
      opts: null,
      isSaveDialog: false,
      saveFileName: '',
      loading: false,
      page: 1,
      localShowHiddenFile: false,
      fileSelected: null,
      selectedFiles: [],
      lastClickedIndex: null,
      pageSize: 100,
      list: [],
      localPathTemp: p,
      localPath: p
    }
  }

  componentDidMount () {
    window.addEventListener('message', this.handleMsg)
  }

  componentWillUnmount () {
    window.removeEventListener('message', this.handleMsg)
  }

  handleBrowserUpload = () => {
    if (this.fileInputRef) {
      this.fileInputRef.click()
    }
  }

  handleBrowserFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const fileContent = reader.result
      const fileName = file.name
      this.setState({ opts: null })
      window.postMessage({
        type: 'handleDialog',
        data: { fileContent, fileName }
      }, window.location.origin)
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  handleBrowserDownload = async () => {
    const { opts } = this.state
    if (!opts?.filename || opts.content === undefined) return
    const { filename, content } = opts
    const json = /\.json$/i.test(filename)
    const blob = new Blob([content], { type: json ? 'application/json' : 'text/plain;charset=utf-8' })
    // In the Android WebView blob-anchor downloads are a silent no-op, save
    // via the native MediaStore/Downloads path when available.
    try {
      if (window.et.saveTextNative && await window.et.canSaveNative?.()) {
        const saved = json && window.et.saveBlobNative
          ? await window.et.saveBlobNative(filename, blob)
          : await window.et.saveTextNative(filename, content)
        notification.success({ message: s('saved'), description: saved || filename })
        this.handleClose()
        return
      }
    } catch (e) {
      console.log('[electerm-android] native save failed:', e)
      notification.error({ message: 'Save failed: ' + (e instanceof Error ? e.message : String(e)) })
      return
    }
    // No native saver. The anchor fallback works on desktop browsers but is
    // a silent no-op in Android WebView — report instead of fake success.
    if (window.et && window.et.downloadDiag) {
      const diag = await window.et.downloadDiag()
      const inWebView = diag.isAndroidWebView || diag.isNativePlatform
      if (inWebView) {
        notification.error({ message: 'Download failed: native file saver unavailable' })
        return
      }
    }
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    this.handleClose()
  }

  handleMsg = (e: MessageEvent<{ type: string, data?: DialogOptions }>) => {
    if (e.source !== window) return
    const opts = e.data?.data || {}
    const folder = this.state.localPath || window.pre.home || window.et.home || '/'
    if (e?.data?.type === 'openDialog') {
      this.setState({ opts, localPath: folder, localPathTemp: folder, isSaveDialog: false, saveFileName: '' }, this.localList)
    } else if (e?.data?.type === 'saveDialog') {
      const defaultName = opts.defaultPath || ''
      this.setState({ opts, localPath: folder, localPathTemp: folder, isSaveDialog: true, saveFileName: defaultName }, this.localList)
    }
  }

  handlePageChange = (page: number, pageSize: number) => {
    this.setState({ page, pageSize, lastClickedIndex: null })
  }

  handleClose = () => {
    const { isSaveDialog } = this.state
    if (isSaveDialog) {
      window.postMessage({
        type: 'closeSaveDialog'
      }, window.location.origin)
    } else {
      window.postMessage({
        type: 'closeDialog'
      }, window.location.origin)
    }
    this.setState({ opts: null })
  }

  isMultiSelectMode = () => {
    const { opts, isSaveDialog } = this.state
    const properties = opts?.properties || []
    return !isSaveDialog &&
      properties.includes('openFile') &&
      properties.includes('multiSelections')
  }

  handleSubmit = () => {
    const { selectedFiles, fileSelected, localPath, isSaveDialog, saveFileName } = this.state
    if (isSaveDialog) {
      const name = saveFileName.trim()
      if (!name) {
        return notification.warning({ message: 'Please enter a file name' })
      }
      const filePath = resolve(localPath, name)
      this.setState({ opts: null })
      window.postMessage({
        type: 'handleSaveDialog',
        data: { canceled: false, filePath }
      }, window.location.origin)
      return
    }
    if (selectedFiles.length) {
      const paths = selectedFiles.map(f => resolve(localPath, f.name))
      this.setState({ opts: null })
      window.postMessage({
        type: 'handleDialog',
        data: paths
      }, window.location.origin)
      return
    }
    const p = fileSelected
      ? resolve(localPath, fileSelected.name)
      : localPath
    this.setState({
      opts: null
    })
    window.postMessage({
      type: 'handleDialog',
      data: [p]
    }, window.location.origin)
  }

  localList = async () => {
    this.setState({
      loading: true,
      fileSelected: null,
      selectedFiles: [],
      lastClickedIndex: null
    })
    const {
      localPath,
      opts,
      isSaveDialog
    } = this.state
    const properties = opts?.properties || []
    const func = !isSaveDialog && properties.includes('openDirectory')
      ? 'readdirOnly'
      : 'readdirAndFiles'
    const listing = ++this.listing
    try {
      // These web-only operations are absent from the renderer's desktop fs adapter.
      const list = await window.wsFetch<DialogFile[]>({ action: 'fs', func, args: [localPath] })
      if (listing !== this.listing) return
      this.history.remember(localPath)
      window.localStorage.setItem(this.lsKey, localPath)
      this.setState({ list, loading: false, page: 1 })
    } catch (error) {
      if (listing !== this.listing) return
      this.setState({ list: [], loading: false })
      window.store.onError(error)
    }
  }

  onChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    this.setState({ localPathTemp: e.target.value })
  }

  onGoto = (type: string, event?: React.SyntheticEvent) => {
    event?.preventDefault()
    const path = this.state.localPathTemp
    if (!isValidPath(path)) return notification.warning({ message: 'path not valid' })
    this.navigate(type, path)
  }

  toggleShowHiddenFile = () => {
    this.setState(state => ({
      localShowHiddenFile: !state.localShowHiddenFile,
      page: 1,
      selectedFiles: [],
      fileSelected: null,
      lastClickedIndex: null
    }))
  }

  navigate = (_type: string, path: string) => {
    this.setState({ localPath: path, localPathTemp: path }, this.localList)
  }

  gotoHome = () => this.navigate('local', window.pre.home || window.et.home || '/')

  goParent = () => {
    const { localPath } = this.state
    const parent = resolve(localPath, '..')
    if (parent !== localPath) this.navigate('local', parent)
  }

  get visibleFiles () {
    const { list, localShowHiddenFile } = this.state
    return localShowHiddenFile ? list : list.filter(item => !item.name.startsWith('.'))
  }

  handleClickFile = (item: DialogFile, index: number, event: React.MouseEvent) => {
    const { isSaveDialog } = this.state
    if (isSaveDialog) {
      if (!item.isDirectory) {
        this.setState({
          fileSelected: item,
          saveFileName: item.name,
          selectedFiles: [item]
        })
      } else {
        this.setState({
          fileSelected: item,
          selectedFiles: [item]
        })
      }
      return
    }
    if (!this.isMultiSelectMode()) {
      this.setState({
        fileSelected: item,
        selectedFiles: [item],
        lastClickedIndex: index
      })
      return
    }
    // multi-select file mode
    const { selectedFiles, lastClickedIndex } = this.state
    const shift = event?.shiftKey
    const meta = event?.metaKey || event?.ctrlKey
    if (shift && lastClickedIndex !== null) {
      const start = Math.min(lastClickedIndex, index)
      const end = Math.max(lastClickedIndex, index)
      const range = this.visibleFiles.slice(start, end + 1)
      this.setState({
        selectedFiles: range,
        fileSelected: item
      })
      event?.preventDefault?.()
    } else if (meta) {
      const exists = selectedFiles.some(f => f.name === item.name)
      const next = exists
        ? selectedFiles.filter(f => f.name !== item.name)
        : [...selectedFiles, item]
      this.setState({
        selectedFiles: next,
        fileSelected: next.length ? item : null,
        lastClickedIndex: index
      })
      event?.preventDefault?.()
    } else {
      this.setState({
        selectedFiles: [item],
        fileSelected: item,
        lastClickedIndex: index
      })
    }
  }

  handleDbClickFile = (item: DialogFile) => {
    if (item.isDirectory) this.navigate('local', resolve(this.state.localPath, item.name))
  }

  renderSaveInput () {
    const {
      isSaveDialog,
      saveFileName
    } = this.state
    if (!isSaveDialog) {
      return null
    }
    return (
      <div className='pd1b'>
        <Input
          value={saveFileName}
          placeholder='File name'
          prefix={<SaveOutlined />}
          onChange={e => this.setState({ saveFileName: e.target.value })}
        />
      </div>
    )
  }

  renderHeader () {
    const {
      localPath,
      localPathTemp,
      loading,
      localShowHiddenFile
    } = this.state
    const props = {
      type: typeMap.local,
      onChange: this.onChange,
      onGoto: this.onGoto,
      localPath,
      localShowHiddenFile,
      toggleShowHiddenFile: this.toggleShowHiddenFile,
      localPathTemp,
      history: this.history,
      navigate: this.navigate,
      gotoHome: this.gotoHome,
      goParent: this.goParent,
      loadingSftp: loading
    }
    return (
      <div className='file-dialog-header'>
        <AddressBar
          {...props}
        />
      </div>
    )
  }

  renderFooter () {
    const e = window.translate
    const {
      isSaveDialog,
      selectedFiles
    } = this.state
    const opts = this.state.opts
    const properties = opts?.properties || []
    const disabled = !isSaveDialog &&
      properties.includes('openFile') &&
      selectedFiles.length === 0
    const noBrowserTransfer = opts?.noBrowserTransfer
    const showBrowserUpload = !noBrowserTransfer && !isSaveDialog && properties.includes('openFile')
    const showBrowserDownload = !noBrowserTransfer && !isSaveDialog && opts?.content
    return (
      <div className='file-select-dialog-footer'>
        <div className='file-select-dialog-footer-actions'>
          {this.renderPager()}
          {showBrowserUpload && (
            <Button
              onClick={this.handleBrowserUpload}
            >
              <UploadOutlined /> {e('uploadFromBrowser')}
            </Button>
          )}
          {showBrowserDownload && (
            <Button
              onClick={this.handleBrowserDownload}
            >
              <DownloadOutlined /> {e('downloadFromBrowser')}
            </Button>
          )}
        </div>
        <div className='file-select-dialog-footer-submit'>
          <Button
            type='primary'
            onClick={this.handleClose}
          >
            {s('cancel')}
          </Button>
          <Button
            type='primary'
            onClick={this.handleSubmit}
            disabled={disabled}
          >
            {s('submit')}
          </Button>
        </div>
      </div>
    )
  }

  renderList () {
    const { selectedFiles, page, pageSize } = this.state
    const all = this.visibleFiles.slice((page - 1) * pageSize, page * pageSize)
    const offset = (page - 1) * pageSize
    const selectedNames = new Set(selectedFiles.map(f => f.name))
    return (
      <div className='file-dialog-list-wrap'>
        {
          all.map((item, i) => {
            const index = offset + i
            return (
              <FileItem
                file={item}
                key={item.name}
                selected={selectedNames.has(item.name)}
                onDbClick={this.handleDbClickFile}
                onClick={(file, ev) => this.handleClickFile(file, index, ev)}
              />
            )
          })
        }
      </div>
    )
  }

  renderPager () {
    const {
      page,
      pageSize
    } = this.state
    const len = this.visibleFiles.length
    if (len <= pageSize) {
      return null
    }
    return (
      <Pagination
        total={len}
        current={page}
        pageSize={pageSize}
        onChange={this.handlePageChange}
        className='file-dialog-pager'
      />
    )
  }

  renderContent = () => {
    const {
      opts,
      loading,
      isSaveDialog
    } = this.state
    const props = {
      maskClosable: false,
      open: true,
      width: 'min(800px, 90vw)',
      title: opts?.title || (isSaveDialog ? 'Save As' : 'Open'),
      footer: this.renderFooter(),
      onCancel: this.handleClose,
      wrapClassName: 'file-select-modal'
    }
    return (
      <ConfigProvider theme={window.store.uiThemeConfig}>
        <input
          type='file'
          ref={r => { this.fileInputRef = r }}
          className='hide'
          onChange={this.handleBrowserFileChange}
        />
        <Modal {...props}>
          <Spin spinning={loading}>
            {this.renderSaveInput()}
            {this.renderHeader()}
            {this.renderList()}
          </Spin>
        </Modal>
      </ConfigProvider>
    )
  }

  render () {
    const {
      opts
    } = this.state
    if (!opts) {
      return null
    }
    return this.renderContent()
  }
}
