// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MCP_SETTINGS_HEADER, MCP_SETTINGS_PATH } from '../../shared/mcp'
import { McpSettingsSection } from './McpSettingsSection'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('agent access settings', () => {
  it('gets the actual server state, copies its configuration, and hides the revoked key when off', async () => {
    const user = userEvent.setup()
    const key = 'x'.repeat(43)
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ enabled: false }))
      .mockResolvedValueOnce(Response.json({ enabled: true, token: key }))
      .mockResolvedValueOnce(Response.json({ enabled: false }))
    vi.stubGlobal('fetch', fetch)
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText')
    render(<McpSettingsSection />)
    const toggle = screen.getByRole<HTMLInputElement>('switch', { name: 'HTTP MCP server' })
    await waitFor(() => expect(toggle.disabled).toBe(false))
    expect(toggle.checked).toBe(false)
    await user.click(toggle)
    await waitFor(() => expect(toggle.checked).toBe(true))
    expect(fetch).toHaveBeenLastCalledWith(MCP_SETTINGS_PATH, expect.objectContaining({
      method: 'POST', headers: { [MCP_SETTINGS_HEADER]: '1' }, credentials: 'omit',
    }))
    await user.click(screen.getByRole('button', { name: 'Copy VS Code configuration' }))
    expect(clipboard).toHaveBeenCalledWith(expect.stringContaining(`Bearer ${key}`))
    expect(clipboard).toHaveBeenCalledWith(expect.stringContaining(`${window.location.origin}/mcp`))
    await user.click(toggle)
    await waitFor(() => expect(toggle.checked).toBe(false))
    expect(fetch).toHaveBeenLastCalledWith(MCP_SETTINGS_PATH, expect.objectContaining({ method: 'DELETE' }))
    expect(screen.queryByRole('button', { name: 'Copy VS Code configuration' })).toBeNull()
    expect(screen.queryByText(new RegExp(key))).toBeNull()
  })

  it.each([
    ['a static preview', () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } })],
    ['a LAN deployment', () => new Response(null, { status: 404 })],
  ] as const)('does not offer MCP key management in %s', async (_surface, response) => {
    vi.stubGlobal('fetch', vi.fn(async () => response()))
    render(<McpSettingsSection />)
    expect(await screen.findByText(/HTTP MCP cannot be managed here/)).toBeTruthy()
    expect(screen.getByRole<HTMLInputElement>('switch', { name: 'HTTP MCP server' }).disabled).toBe(true)
  })

  it('does not claim a failed change succeeded and can refresh the server state', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ enabled: false }))
      .mockRejectedValueOnce(new Error('Connection interrupted'))
      .mockResolvedValueOnce(Response.json({ enabled: true, token: 'z'.repeat(43) })))
    render(<McpSettingsSection />)
    const toggle = screen.getByRole<HTMLInputElement>('switch', { name: 'HTTP MCP server' })
    await waitFor(() => expect(toggle.disabled).toBe(false))
    await user.click(toggle)
    expect((await screen.findByRole('alert')).textContent).toContain('Could not confirm the change')
    expect(toggle.disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Refresh MCP status' }))
    await waitFor(() => expect(toggle.checked).toBe(true))
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
