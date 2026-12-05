import { useCallback, useEffect, useRef, useState } from 'react'
import { isMcpSettings, MCP_PATH, MCP_SETTINGS_HEADER, MCP_SETTINGS_PATH } from '../../shared/mcp'
import type { McpSettings } from '../../shared/mcp'

export function McpSettingsSection() {
  const [settings, setSettings] = useState<McpSettings | null>(null)
  const [busy, setBusy] = useState(true)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)

  const request = useCallback(async (method: 'GET' | 'POST' | 'DELETE') => {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch(MCP_SETTINGS_PATH, {
        method,
        headers: { [MCP_SETTINGS_HEADER]: '1' },
        credentials: 'omit',
        cache: 'no-store',
        signal: controller.signal,
      })
      if (method === 'GET' && (response.status === 404 || (response.ok
        && !response.headers.get('content-type')?.startsWith('application/json')))) {
        if (!controller.signal.aborted) {
          setSettings(null)
          setNotice('HTTP MCP cannot be managed here. For a LAN deployment, ask the server owner for its connection key.')
        }
        return
      }
      if (!response.ok) throw new Error('MCP settings request failed.')
      const status: unknown = await response.json()
      if (!isMcpSettings(status)) throw new Error('Invalid MCP settings response.')
      if (!controller.signal.aborted) setSettings(status)
    } catch {
      if (!controller.signal.aborted) {
        setSettings(null)
        setError(method === 'GET'
          ? 'Could not load MCP settings. Check that the local Jellybox server is running, then refresh.'
          : 'Could not confirm the change. Refresh to check whether the MCP server is on.')
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }, [])

  useEffect(() => {
    void request('GET')
    return () => pending.current?.abort()
  }, [request])

  const endpoint = `${window.location.origin}${MCP_PATH}`
  const configuration = settings?.enabled ? JSON.stringify({
    servers: {
      jellybox: { type: 'http', url: endpoint, headers: { Authorization: `Bearer ${settings.token}` } },
    },
  }, null, 2) : null

  async function copyConfiguration() {
    if (!configuration) return
    setError('')
    setNotice('')
    const signal = pending.current?.signal
    try {
      await navigator.clipboard.writeText(configuration)
      if (!signal?.aborted) setNotice('VS Code configuration copied. It includes the connection key.')
    } catch {
      if (!signal?.aborted) setError('Could not copy the configuration. Open it below and copy it manually.')
    }
  }

  const status = busy ? (settings ? 'Updating...' : 'Checking...') : settings ? (settings.enabled ? 'On' : 'Off') : 'Unavailable'

  return <section className="settings-section" aria-labelledby="mcp-heading">
    <h2 id="mcp-heading">Agent access (MCP)</h2>
    <div className="settings-row">
      <div className="settings-copy">
        <h3>HTTP MCP server</h3>
        <p id="mcp-description">Let agent clients use Jellybox&apos;s text and data tools over HTTP. This does not grant access to browser inputs, saved files, or PDF jobs.</p>
        {settings && <p>For localhost, HTTP MCP starts off after each server restart. Turning it off invalidates the connection key for all clients.</p>}
      </div>
      <label className="settings-toggle">
        <input type="checkbox" role="switch" aria-label="HTTP MCP server" aria-describedby="mcp-description mcp-status"
          checked={settings?.enabled ?? false} disabled={busy || !settings}
          onChange={(event) => void request(event.target.checked ? 'POST' : 'DELETE')} />
        <span id="mcp-status" role="status">{status}</span>
      </label>
    </div>
    <p className="settings-hint">Only connect trusted clients. Your client may send tool arguments and results to its model provider.</p>
    <div className="settings-actions settings-mcp-actions">
      <button className="text-button" type="button" disabled={busy} onClick={() => void request('GET')}>Refresh MCP status</button>
      {configuration && <button className="button" type="button" disabled={busy}
        onClick={() => void copyConfiguration()}>Copy VS Code configuration</button>}
    </div>
    {notice && <p className="settings-hint" role="status">{notice}</p>}
    {error && <p className="error-message" role="alert">{error}</p>}
    {configuration && <div className="settings-mcp-connection">
      <p><strong>Streamable HTTP URL:</strong> <code>{endpoint}</code></p>
      <p>In other clients, use this URL and the Authorization header shown below. Keep the connection key private.</p>
      <details>
        <summary>Show VS Code configuration</summary>
        <pre tabIndex={0} aria-label="VS Code MCP configuration">{configuration}</pre>
      </details>
    </div>}
  </section>
}
