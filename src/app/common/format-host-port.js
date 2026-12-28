import { isIPv6 } from 'node:net'

// Socket APIs use bare IPv6 addresses. A combined host:port needs brackets.
export default function formatHostPort (host, port) {
  return isIPv6(host) ? `[${host}]:${port}` : `${host}:${port}`
}
