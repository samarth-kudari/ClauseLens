import { useEffect, useState } from 'react'
import { fetchHealth } from '../api'

export function useHealth() {
  const [status, setStatus] = useState('checking') // 'checking' | 'connected' | 'offline'

  useEffect(() => {
    const controller = new AbortController()

    async function check() {
      try {
        const data = await fetchHealth(controller.signal)
        if (data?.status === 'ok') {
          setStatus('connected')
        } else {
          setStatus('offline')
        }
      } catch (err) {
        if (err.name !== 'AbortError') {
          setStatus('offline')
        }
      }
    }

    check()
    return () => controller.abort()
  }, [])

  return status
}
