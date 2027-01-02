import { connectEndpoint, configuredCredentials } from './connect.js'
import { endpointFields, buildConnectOptions } from './options.js'
import { supported } from '../ssh2-supported.js'

// Each SSH endpoint negotiates its own algorithms.
const hopFields = [...endpointFields, ...Object.keys(supported)]

export function firstHopOptions (options) {
  const result = { ...options }
  if (!options.hasHopping || !options.connectionHoppings?.length) return result

  const [first, ...rest] = options.connectionHoppings
  const destination = {}
  for (const field of [...hopFields, 'interactiveValues', 'isMFA']) {
    destination[field] = options[field]
    result[field] = first[field]
  }
  // Hops inherit the bookmark agent unless they specify their own.
  const agentDefaults = { useSshAgent: options.useSshAgent, sshAgent: options.sshAgent }
  result.useSshAgent = first.useSshAgent ?? options.useSshAgent
  result.sshAgent = first.sshAgent ?? options.sshAgent
  result.connectionHoppings = [...rest, destination].map(hop => ({ ...agentDefaults, ...hop }))
  return result
}

async function connectHop (session, upstream, hop, isDestination) {
  const shared = { ...session.initOptions }
  for (const field of hopFields) delete shared[field]
  const options = buildConnectOptions({ ...shared, ...hop })
  const { host, port = 22 } = options
  return connectEndpoint(session, options, configuredCredentials(options), {
    upstream,
    target: { host, port },
    forwardX11: isDestination,
    bookmarkEndpoint: isDestination && session.initOptions.hasHopping,
    keyboardOnly: !!hop.isMFA,
    interactiveValues: hop.interactiveValues
  })
}

export async function connectHops (session, hops) {
  session.conns = []
  for (const [index, hop] of hops.entries()) {
    const upstream = session.conn
    const downstream = await connectHop(session, upstream, hop, index === hops.length - 1)
    session.conns.push(upstream)
    session.conn = downstream
  }
}
