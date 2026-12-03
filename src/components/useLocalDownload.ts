import { useCallback, useRef } from 'react'
import { useWorkspaceNavigation } from '../navigation'

export function useLocalDownload() {
  const downloads = useRef(new Map<string, number>())

  const clearDownloads = useCallback(() => {
    for (const [url, timer] of downloads.current) {
      window.clearTimeout(timer)
      URL.revokeObjectURL(url)
    }
    downloads.current.clear()
  }, [])

  useWorkspaceNavigation(clearDownloads)

  const requestDownload = useCallback((blob: Blob, filename: string) => {
    if (typeof URL.createObjectURL !== 'function' || typeof URL.revokeObjectURL !== 'function') {
      throw new Error('Local downloads need object URL support in a current browser.')
    }
    const link = document.createElement('a')
    const url = URL.createObjectURL(blob)
    const timer = window.setTimeout(() => {
      URL.revokeObjectURL(url)
      downloads.current.delete(url)
    }, 1000)
    downloads.current.set(url, timer)
    try {
      link.href = url
      link.download = filename
      document.body.append(link)
      link.click()
    } catch (failure) {
      window.clearTimeout(timer)
      URL.revokeObjectURL(url)
      downloads.current.delete(url)
      throw failure
    } finally {
      link.remove()
    }
  }, [])

  return { requestDownload, clearDownloads }
}
