import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cwd, version } from './common.js'
import { resolve } from 'path'
import def from './def.js'
import settingsExtensions from './settings-extensions.js'
import remoteViewer from './remote-viewer.js'

function buildInput () {
  return {
    electerm: resolve(cwd, 'src/client/entry-web/electerm.tsx'),
    basic: resolve(cwd, 'src/client/entry-web/basic.ts'),
    worker: resolve(cwd, 'src/client/entry-web/worker.ts')
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  // Keep preloaded chunks and assets on the same deployment path as the entry.
  base: './',
  plugins: [
    {
      name: 'web-xterm',
      enforce: 'pre',
      resolveId (source, importer) {
        // Both live terminals and paused views use the renderer's lazy loader.
        if (source === '@xterm/xterm' && importer?.endsWith('/terminal/xterm-loader.js')) {
          return resolve(cwd, 'src/client/web-components/web-xterm.ts')
        }
      }
    },
    settingsExtensions(),
    remoteViewer(),
    react({ include: /\.(mdx|js|jsx|ts|tsx|mjs)$/ })
  ],
  define: def,
  publicDir: false,
  // the login page's 3D logo model (simple-auth/login-logo-3d.ts) is imported
  // as a URL and emitted next to the other assets
  assetsInclude: ['**/*.glb'],
  legacy: {
    inconsistentCjsInterop: true
  },
  resolve: {
    alias: {
      'ironrdp-wasm': resolve(cwd, 'node_modules/ironrdp-wasm/pkg/rdp_client.js'),
      '@novnc/novnc/core/rfb': resolve(cwd, 'node_modules/@novnc/novnc/core/rfb.js'),
      // VncSession expects a synchronous clipboard. Browsers read it asynchronously.
      './clipboard-sync.js': resolve(cwd, 'src/client/web-components/vnc-clipboard.ts'),
      // @xterm/addon-ligatures bundles lru-cache@11, which calls
      // channel()/tracingChannel() from node:diagnostics_channel at import time.
      // In the renderer (browser) context Vite stubs Node builtins and the call
      // throws. lru-cache only uses it for optional metrics, so a no-op stub is
      // safe. Covers both bare `diagnostics_channel` and the `node:` prefix.
      'node:diagnostics_channel': resolve(cwd, 'build/vite/diagnostics-channel-stub.js'),
      diagnostics_channel: resolve(cwd, 'build/vite/diagnostics-channel-stub.js')
    }
  },
  optimizeDeps: {
    exclude: ['ironrdp-wasm']
  },
  // assetsInclude: ['**/*.wasm'],
  root: resolve(cwd),
  build: {
    target: 'esnext',
    cssCodeSplit: true,
    manifest: '.vite/manifest.json',
    emptyOutDir: false,
    outDir: resolve(cwd, 'dist/assets'),
    rollupOptions: {
      input: buildInput(),
      output: {
        format: 'esm',
        codeSplitting: {
          minSize: 150000,
          groups: [
            {
              name: 'react-core',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 20
            },
            {
              name: 'antd-icons',
              tags: ['$initial'],
              minSize: 0,
              test: /node_modules[\\/]@ant-design[\\/]icons[\\/]/,
              priority: 19
            },
            {
              name: 'vendor-utils',
              test: /node_modules[\\/](lodash-es|@electerm[\\/]manate|classnames|json-deep-copy|fast-deep-equal|filesize|dayjs|nanoid|uid|is-plain-object|copy-to-clipboard)[\\/]/,
              priority: 18
            },
            {
              // Coalesce dependencies shared with lazy panels without pulling
              // their private JS or styles into the initial request graph.
              name: 'shared',
              tags: ['$initial'],
              minShareCount: 2,
              minSize: 0
            }
          ]
        },
        entryFileNames: `js/[name]-${version}.js`,
        chunkFileNames: `chunk/[name]-${version}-[hash].js`,
        assetFileNames: chunkInfo => {
          const { name } = chunkInfo
          if (/\.(png|jpe?g|gif|svg|webp|ico|bmp)$/i.test(name)) {
            return `images/${name}`
          } else {
            return 'assets/[name]-[hash][extname]'
          }
        }
      }
    }
  }
})
