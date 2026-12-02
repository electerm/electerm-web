<h1 align="center" style="padding-top: 60px;padding-bottom: 40px;">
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

electerm is open-sourced terminal/ssh/sftp/telnet/serialport/RDP/VNC/Spice/ftp client(Linux, Mac, Windows, Android, HarmonyOS, iOS).

Besides mainstream Windows/macOS/Linux/Android, electerm also supports HarmonyOS, iOS, and older systems — Ubuntu 18, Windows 7, macOS 10+, and special Chinese Linux distributions such as UOS, Kylin, and LoongArch (both old-world and new-world), as well as RISC-V (riscv64) and PowerPC 64-bit little-endian (ppc64le) Linux.

<p align="center">
  <a href="https://electerm.org">Homepage / Downloads</a> ·
  <a href="https://theme.electerm.org">Theme</a> ·
  <a href="https://github.com/electerm/electerm-web-docker">Docker</a> ·
  <a href="https://demo.electerm.org">Online demo</a> ·
  <a href="https://github.com/electerm/electerm-android">Android</a> ·
  <a href="https://play.google.com/store/apps/details?id=org.electerm.electerm">Google Play</a> ·
  <a href="https://github.com/electerm/electerm-harmony">HarmonyOS</a> ·
  <a href="https://apps.apple.com/us/app/electerm/id6792971552">Apple App Store</a> ·
  <a href="https://appgallery.huawei.com/app/detail?id=org.electerm.electerm">Huawei AppGallery</a> ·
  <a href="https://www.microsoft.com/store/apps/9NCN7272GTFF">Microsoft Store</a> ·
  <a href="https://snapcraft.io/electerm">Snap Store</a> ·
  <a href="https://repos.electerm.org/deb">deb repo</a> ·
  <a href="https://repos.electerm.org/rpm">rpm repo</a>
</p>

- 🌐 **[electerm online](https://cloud.electerm.org)** — Public free online electerm app
- 🤖 **[electerm AI](https://ai.electerm.org)** — Free AI for electerm users
- 💻 **[electerm-web](https://github.com/electerm/electerm-web)** — Web app version running in browser (including mobile device)

<div align="center">
  <img src="https://github.com/electerm/electerm-resource/raw/master/static/images/electerm.gif", alt="" />
</div>

## Features

- Works as a terminal/file manager, ssh/sftp/ftp/telnet/serialport/RDP/VNC/Spice client
- 🇺🇸 🇨🇳 🇧🇷 🇷🇺 🇪🇸 🇫🇷 🇹🇷 🇭🇰 🇯🇵 🇸🇦 🇩🇪 🇰🇷 Multi-language support([electerm-locales](https://github.com/electerm/electerm-locales), contributions/fixes welcome)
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
# with nodejs 22.x

git clone git@github.com:electerm/electerm-web.git
cd electerm-web
cp .sample.env .env
# To require login, set ENABLE_AUTH=1 and a unique SERVER_PASS in .env.
# edit DB_PATH to set db path, default path ./database
# to use same data as desktop electerm
# for Mac OS DB_PATH="/Users/<your-user-name>/Library/Application Support/electerm"
# for Linux OS DB_PATH="/home/<your-user-name>/.config/electerm"
# for Windows OS DB_PATH="C:\\Users\\<your-user-name>\\AppData\\Roaming\\electerm"
# edit DB_TYPE to choose db implementation, default sqlite
# DB_TYPE=custom uses your own db from config.js, see config.sample.js
npm config set legacy-peer-deps true
npm i

# start webpack dev server
npm start

# in a separate terminal session run app
npm run dev

#then visit http://127.0.0.1:5580 with browser

# code format check
npm run lint

# code format fix
npm run fix
```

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

## License

MIT

### Optional self-hosted login verification

With `ENABLE_AUTH` and `SERVER_PASS` configured, set any of the following
environment variables (including in Docker). All additional checks default to
off; no third-party CAPTCHA service or API key is required.

| Variable | Value / purpose |
| --- | --- |
| `CAPTCHA_TYPE` | `none` (default), `image` (characters), or `slider` (puzzle) |
| `ENABLE_EMAIL_2FA` | `1` to require an emailed code |
| `SMTP_HOST`, `SMTP_PORT` | SMTP server, port (default 587, STARTTLS required; 465 uses TLS) |
| `SMTP_USER`, `SMTP_PASS` | SMTP credentials, if required |
| `SMTP_FROM`, `AUTH_EMAIL` | Sender and fixed administrator recipient |
| `ENABLE_TOTP` | `1` to require an authenticator code |
| `TOTP_SECRET` | Random Base32 secret encoding at least 20 bytes |

Generate a TOTP secret with `python3 -c 'import base64,secrets; print(base64.b32encode(secrets.token_bytes(20)).decode())'`.
Keep it private and add it manually to a compatible authenticator as a
time-based account (SHA-1, six digits, 30 seconds). Store the secret and SMTP
credentials securely; do not commit them to source control. Both email and TOTP
are required if both are enabled. The existing session is issued only after
every required check passes. CAPTCHA is valid for two minutes and single-use;
second-factor challenges expire after five minutes with at most five attempts.
Email issuance is limited to once per minute per instance.

Use HTTPS and configure `PUBLIC_ORIGIN` for Internet-facing deployments.
CAPTCHAs are only a deterrent to automation, not a second authentication
factor. Challenges and replay tracking are in memory, intended for a single
server instance; restarts invalidate challenges and reset replay tracking.
Rate limits use the connection's peer address, which may be a shared reverse
proxy. If a factor is lost, an administrator with server access must update the
configuration and restart. Email cannot be sent without a working TLS-enabled
SMTP server. No external CAPTCHA services are used.

Implementation uses [OTPAuth](https://github.com/hectorm/otpauth) (MIT)
for TOTP, [captcha-canvas](https://github.com/Shashank3736/captcha-canvas)
(Apache-2.0) for character images, and [node-puzzle](https://github.com/caijf/node-puzzle)
(MIT) for slider puzzle rendering. The CAPTCHA rendering libraries use optional
native canvas dependencies: install optional dependencies on a supported
platform, with the skia-canvas install script enabled and system fonts
available. If a renderer is unavailable, CAPTCHA requests fail closed (503);
password-only and TOTP/email modes do not load the native renderers.
