<h1 style="padding-top: 60px;padding-bottom: 40px;">
    <a href="https://electerm.github.io/electerm">
        <img src="https://github.com/electerm/electerm-resource/raw/master/static/images/electerm.png", alt="" />
    </a>
</h1>

[English](README.md) | [中文](README_cn.md)

# electerm-web [![Tweet](https://img.shields.io/twitter/url/http/shields.io.svg?style=social)](https://twitter.com/intent/tweet?text=Open%20sourced%20terminal%2Fssh%2Fsftp%20client(linux%2C%20mac%2C%20win)&url=https%3A%2F%2Fgithub.com%2Felecterm%2Felecterm-web&hashtags=electerm,ssh,terminal,sftp,vnc,rdp,spice,ftp,telnet,serialport)

This is web app version of [electerm app](https://github.com/electerm/electerm), running in browser, almost has the same features as the desktop version.

[![GitHub version](https://img.shields.io/github/release/electerm/electerm/all.svg)](https://github.com/electerm/electerm/releases)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/electerm/electerm-dev/blob/master/LICENSE)
[![JavaScript Style Guide](https://img.shields.io/badge/code_style-standard-brightgreen.svg)](https://standardjs.com)
[![GitHub Sponsors](https://img.shields.io/github/sponsors/electerm?label=Sponsors)](https://github.com/sponsors/electerm)
[![X](https://img.shields.io/badge/X-@zxdong-black?logo=x)](https://x.com/zxdong)

electerm is an open-source terminal that supports SSH, SFTP, Telnet, serial connections, RDP, VNC, Spice, and FTP (Linux, Mac, Windows, Android, HarmonyOS, iOS).

<p>
  <a href="https://electerm.org/#windows"><img src="src/client/statics/platforms/windows.svg" width="104" alt="Download for Windows"></a>
  <a href="https://electerm.org/#mac"><img src="src/client/statics/platforms/mac.svg" width="104" alt="Download for macOS"></a>
  <a href="https://electerm.org/#linux"><img src="src/client/statics/platforms/linux.svg" width="104" alt="Download for Linux"></a>
  <a href="https://electerm.org/#android"><img src="src/client/statics/platforms/android.svg" width="104" alt="Download for Android"></a>
  <a href="https://electerm.org/#harmony"><img src="src/client/statics/platforms/harmony.svg" width="104" alt="Download for HarmonyOS"></a>
  <a href="https://electerm.org/#ios"><img src="src/client/statics/platforms/ios.svg" width="104" alt="Download for iOS"></a>
</p>

<p>
  <a href="https://electerm.org/#windows-win7">Windows&nbsp;7</a>&nbsp;·&nbsp;<a href="https://electerm.org/#mac-old">macOS&nbsp;10.15+</a>
  &emsp;
  <a href="https://electerm.org/#linux-x86_64_legacy">Ubuntu&nbsp;18.04</a>&nbsp;·&nbsp;<a href="https://electerm.org/#linux-x86_64_legacy">UOS</a>&nbsp;·&nbsp;<a href="https://electerm.org/#linux-x86_64_legacy">Kylin</a>
  &emsp;
  <a href="https://electerm.org/#linux-loong64">LoongArch</a>&nbsp;·&nbsp;<a href="https://electerm.org/#linux-riscv64">RISC&#8209;V</a>&nbsp;·&nbsp;<a href="https://electerm.org/#linux-ppc64le">PowerPC</a>
</p>

<p>
  <a href="https://electerm.org">Home</a> ·
  <a href="https://demo.electerm.org">Demo</a> ·
  <a href="https://docs.electerm.org">Docs</a> ·
  <a href="https://theme.electerm.org">Theme</a> ·
  <a href="https://github.com/electerm/electerm-web-docker">Docker</a> ·
  <a href="https://www.microsoft.com/store/apps/9NCN7272GTFF">Microsoft&nbsp;Store</a> ·
  <a href="https://apps.apple.com/us/app/electerm/id6792971552">App&nbsp;Store</a> ·
  <a href="https://play.google.com/store/apps/details?id=org.electerm.electerm">Google&nbsp;Play</a> ·
  <a href="https://appgallery.huawei.com/app/detail?id=org.electerm.electerm">AppGallery</a> ·
  <a href="https://snapcraft.io/electerm">Snap&nbsp;Store</a>
  <br>
  <a href="https://repos.electerm.org/deb">deb&nbsp;repo</a> ·
  <a href="https://repos.electerm.org/rpm">rpm&nbsp;repo</a> ·
  <a href="https://github.com/electerm/electerm-android">Android</a> ·
  <a href="https://github.com/electerm/electerm-harmony">HarmonyOS</a>
</p>

- 🌐 **[electerm online](https://cloud.electerm.org)** — Public free online electerm app
- 🤖 **[electerm AI](https://ai.electerm.org)** — Free AI for electerm users
- 💻 **[electerm-web](https://github.com/electerm/electerm-web)** — Web app version running in browser (including mobile device)

<div align="center">
  <img src="https://github.com/electerm/electerm-resource/raw/master/static/images/electerm.gif", alt="" />
</div>

## Features

- Works as a terminal/file manager, ssh/sftp/ftp/telnet/serialport/RDP/VNC/Spice client
- [Electerm Remote viewer](#electerm-remote-viewer) for connecting to an Electerm desktop over a LAN or the Internet
- 🇺🇸 🇨🇳 🇧🇷 🇷🇺 🇪🇸 🇫🇷 🇹🇷 🇭🇰 🇯🇵 🇸🇦 🇩🇪 🇰🇷 🇮🇩 🇵🇱 🇭🇺 🇺🇦 🇸🇪 Multi-language support([electerm-locales](https://github.com/electerm/electerm-locales), contributions/fixes welcome)
- Double click to directly edit (small) remote files.
- All kind of auth methods: publicKey, password, ssh agent, certificates, otp, netbird etc.
- Support Zmodem(rz, sz), and [Trzsz](https://github.com/trzsz/trzsz)(trz/tsz).
- Manage SSH tunnels from the session toolbar. For jump-host connections, configure credentials for each host, use the SSH agent on the web server, or answer the login prompt.
- Customizable UI: themes, background image.
- Client-side widgets can style the app, listen for tab opens and status changes, and close tabs.
- Global/session proxy.
- Quick commands/triggers to do predefined tasks and automattic operations
- Sync data including bookmarks to github/gitee secret gist/webdav/custom server/electerm cloud
- Quick input/mirror input to one or all terminals.
- AI assistant integration (supporting multiple LLM API formats — OpenAI Chat Completions, OpenAI Responses, and Anthropic Messages) to help with command suggestions, script writing, and explaining selected terminal content, create bookmarks/themes, and agent mode to directly do terminal operations
- Init from url query string [wiki](https://github.com/electerm/electerm-web/wiki/Init-from-url-query-string)
- Support mobile device(responsive design)

## Migration from v2 to v3

Since electerm-web v3, the application uses SQLite instead of NeDB for better performance and stability. If you're upgrading from v2 and have existing data, you'll need to migrate your data.

### Migration Steps

1. **Install electerm-data-tool**:

   ```bash
   npm install -g electerm-data-tool
   ```

2. **Export your data from NeDB**:

   ```bash
      # data folder should have a nedb-database child folder
      electerm-data-tool --data-path "/path/to/your/data-folder-which-has-nedb-database-sub-folder" --app-type web migrate
   ```

3. **Start electerm-web v3** and go to the **Data Sync** panel

4. **Import your data**: Upload the `data.json` file in the Data Sync panel to restore your data

## Download

todo

## Upgrade

todo

## Support

Would love to hear from you, please tell me what you think, [submit an issue](https://github.com/electerm/electerm-web/issues/new/choose), [Start a new discussion](https://github.com/electerm/electerm-web/discussions/new), [create/fix language files](https://github.com/electerm/electerm-locales) or create pull requests, all welcome.

## Sponsor this project

github sponsor

[https://github.com/sponsors/electerm](https://github.com/sponsors/electerm)

kofi

[https://ko-fi.com/zhaoxudong](https://ko-fi.com/zhaoxudong)

wechat donate

[![wechat donate](https://electerm.org/electerm-wechat-donate.png)](https://github.com/electerm)

## Prerequisites

- git
- Nodejs 24, npm, recommend use [fnm](https://github.com/Schniz/fnm) to install nodejs/npm
- python/make tools, for Linux: `sudo apt install -y make python g++ build-essential`, for MacOS: install Xcode, for Windows, install `vs studio` or `npm install --global --production windows-build-tools`

## One line script to deploy from source code

for Linux or Mac

```sh
curl -o- https://electerm.org/scripts/one-line-web.sh | bash
```
or

```sh
wget -qO- https://electerm.org/scripts/one-line-web.sh | bash
```

for Windows

```powershell
Invoke-WebRequest -Uri "https://electerm.org/scripts/one-line-web.bat" -OutFile "one-line-web.bat"
cmd.exe /c ".\one-line-web.bat"

```

## Deploy from docker image

Check [electerm-web-docker](https://github.com/electerm/electerm-web-docker)

## Dev

```bash
# tested in ubuntu16.04+/mac os 10.13+ only
# needs nodejs/npm, suggest using nvm to install nodejs/npm
# https://github.com/creationix/nvm
# with Node.js 24 or later

git clone git@github.com:electerm/electerm-web.git
cd electerm-web
npm i # creates .env from .sample.env if missing
# To require login, set ENABLE_AUTH=1 and a unique SERVER_PASS in .env.
# edit DB_PATH to set db path, default path ./data
# to use same data as desktop electerm
# for Mac OS DB_PATH="/Users/<your-user-name>/Library/Application Support/electerm"
# for Linux OS DB_PATH="/home/<your-user-name>/.config/electerm"
# for Windows OS DB_PATH="C:\\Users\\<your-user-name>\\AppData\\Roaming\\electerm"
# edit DB_TYPE to choose db implementation, default sqlite
# DB_TYPE=custom uses your own db from config.js, see config.sample.js

# start Vite dev server
npm start

# in a separate terminal session run app
npm run dev

#then visit http://127.0.0.1:5580 with browser

# type-check the web client
npm run typecheck

# code format check
npm run lint

# code format fix
npm run fix
```

### Shared mobile client

The iOS, Android and HarmonyOS installers download `src/` from the main
branch, apply `src/mobile/overrides/` and then apply each app's own
replacements. Vite plugins in `src/build/` adapt the pinned renderer at
build time. Run `npm run typecheck` in each mobile repository to check
the combined TypeScript client.

## Build && run in production

```sh
npm run build

# run production server
npm run prod

# or ./build/bin/run-prod.sh

#then visit http://127.0.0.1:5577 with browser
```

## Run in server

```sh
# Set SERVER_PASS to a unique password in .env
ENABLE_AUTH=1
# PUBLIC_ORIGIN=https://electerm.example.org
DISABLE_LOCAL_TERMINAL=1
# serve the whole app under a sub-path, e.g. https://host/electerm/
# BASE_PATH=electerm

# run prod app
./run-electerm-web.sh

# Check examples/nginx.conf examples/nginx-ssl.conf  for domain binding nginx conf example
# examples/nginx-subpath.conf for the BASE_PATH setup above
```

For remote access, terminate TLS at the proxy and restrict access to the backend. By default the app checks the browser origin against the request Host. Configure the proxy to preserve the external host and port, or set `PUBLIC_ORIGIN` to pin the browser-facing HTTPS origin.

Sessions live in the server process. They expire after 30 minutes of inactivity or 12 hours total. Logout ends the session and closes its WebSockets. Restarting the process signs everyone out. When login is enabled, reload the page and sign in with your existing `SERVER_PASS`. Keep your existing data directory and configuration. The app ignores `SERVER_SECRET` and `TOKEN_EXPIRED_TIME`, so you can leave them in place. Clients using the former JWT API need to adopt cookie sessions.

Leave `ENABLE_AUTH` unset or empty for open access. Anyone who can reach the app can use it without signing in. Any nonempty value (including `0` or `false`) enables password login, as in previous releases.

### Electerm Remote viewer

Start sharing in the Electerm desktop app. Open Electerm Web over HTTPS or on localhost in a WebRTC-capable browser. Select an **Electerm Remote** bookmark or paste the desktop invitation into Quick Connect. Enter the desktop's temporary or static password when prompted. Close the tab to disconnect. Only the desktop app can host a session.

Use a trusted web server. It receives the remote password over the app's WebSocket and authenticates to the desktop using OPAQUE over TLS.

- **LAN** links such as `electerm-remote://192.168.1.10:7443` require the web server to reach the desktop's private IPv4 address and signaling port (default TCP 7443). Loopback addresses refer to the web server. The browser needs a direct WebRTC connection to the desktop.
- **Internet** invitations use the official or a self-hosted signaling server. WebRTC may use a TURN relay if the server provides one. If prompted to trust a self-hosted server, verify its fingerprint with the operator first. You can remove a saved fingerprint in the common settings. Saved fingerprints apply to the web server's database.

### Login extensions

A trusted server extension can add verification to the password login. Register it in the existing `extensions` array in `config.js` and set `ENABLE_AUTH` and `SERVER_PASS`. One extension can own the login flow. Other extensions can continue to use `appExtend`.

| Member of `extension.login` | Contract |
| --- | --- |
| `beforePassword(req, signal)` | Optional. Return `true` to proceed to the password check. |
| `verify(req, res, signal)` | Required. Runs after the password passes on **every** submission. Return `true` to issue a session, return `false` to reject, or send a response such as `res.status(202).json({ ... })` for another step. |
| `challenge(req, res)` | Optional handler for `POST /api/login/challenge`. The host checks the browser origin and sets `Cache-Control: no-store`. The extension controls challenge expiry and issuance limits. |
| `clientFile` | Optional absolute path to a single public browser ES module. It exports `createForm({ React, Input, Button })`, returning a React component that receives `{ lang, text, busy, login, url }`. |

The hooks may be async. The host allows one verification at a time per peer address. It aborts the supplied `AbortSignal` when the client disconnects during verification or the hooks exceed two minutes in total. Pass that signal to external services that support cancellation. A timeout returns 503. A failed verdict or an HTTP 401 sent by the verifier counts toward the normal per-address login limit. The form calls `await login({ password, ...fields })` for each step. A 202 returns the response JSON to the form. A completed login returns an empty string after the app loads the protected constants. Failures return a login translation key. Use `url('/api/login/challenge')` for subpath-aware requests. Keep server configuration and secrets outside the public browser module.

The [self-hosted login example](https://github.com/electerm/electerm-web-login-mfa) includes installation instructions and tests for image and slider CAPTCHA, email codes and TOTP.

### Settings extensions

A trusted server extension can add links to the native Settings sidebar. Each link opens a standalone page in a new browser tab. The extension can build its page with any frontend stack and serve the output through `appExtend`.

Set `ENABLE_AUTH` and `SERVER_PASS`, then register the link in the extension's `settings` array in `config.js`.

```js
import { fileURLToPath } from 'node:url'
import express from 'express'

const settingsDir = fileURLToPath(new URL('../service-settings/dist/', import.meta.url))

export const extensions = [{
  settings: [{
    id: 'service-settings',
    title: { en: 'Service settings', zh: '服务设置' },
    path: '/service-settings/'
  }],
  appExtend (app, requireSession) {
    app.use('/service-settings', requireSession, express.static(settingsDir))
  }
}]
```

- `id` must be unique across all registered links. Use lowercase letters, digits and hyphens, such as `service-settings`.
- `title` can be a string or a map of locale identifiers to strings. Electerm tries the configured locale, its language, `en`, `en_us`, then the first translation. Locale keys such as `zh-CN` and `zh_cn` are equivalent.
- `path` is a same-origin route beginning with `/`. Electerm adds `BASE_PATH` to the link when needed. Use relative asset URLs so the page and its build output work under that prefix.

Electerm includes the links in the signed-in app's configuration. Keep the build output in the extension's directory outside the electerm-web project, and use `requireSession` to protect the HTML, assets, and API routes served by `appExtend`.

## License

MIT
