import { mount } from './mount.tsx'
import { installDownloadFromBrowserHook } from '../web-components/native-file-save.ts'

installDownloadFromBrowserHook()
mount()
