import { useEffect, useState } from 'react'
import { TrustedServers } from '../electerm-react/components/electerm-remote/server-trust.jsx'

export default function ViewerTrust ({ hideIP }: { hideIP: boolean }) {
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1)
    window.addEventListener('remote-trust-change', refresh)
    return () => window.removeEventListener('remote-trust-change', refresh)
  }, [])
  return <TrustedServers revision={revision} hideIP={hideIP} />
}
