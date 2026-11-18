import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// Member photos live in a private bucket; turn storage paths into short-lived URLs.
const cache = new Map() // path -> { url, expires }
const TTL = 3600

export function usePhotoUrls(paths) {
  const key = paths.filter(Boolean).sort().join('|')
  const [urls, setUrls] = useState({})

  useEffect(() => {
    const wanted = key ? key.split('|') : []
    const now = Date.now()
    const fresh = {}
    const missing = []
    for (const p of wanted) {
      const c = cache.get(p)
      if (c && c.expires > now) fresh[p] = c.url
      else missing.push(p)
    }
    setUrls(fresh)
    if (!missing.length) return
    let cancelled = false
    supabase.storage.from('member-photos').createSignedUrls(missing, TTL).then(({ data }) => {
      if (cancelled || !data) return
      const add = {}
      for (const d of data) {
        if (d.signedUrl) {
          cache.set(d.path, { url: d.signedUrl, expires: Date.now() + (TTL - 120) * 1000 })
          add[d.path] = d.signedUrl
        }
      }
      setUrls((u) => ({ ...u, ...add }))
    })
    return () => { cancelled = true }
  }, [key])

  return urls
}

export function forgetPhoto(path) {
  cache.delete(path)
}
