// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { WorkspaceNavigationProvider } from '../navigation'
import { ResultPanel } from './ResultPanel'

vi.mock('./JsonTreePreview', () => { throw new Error('Simulated preview module load failure.') })
afterEach(cleanup)

it('focuses a lazy-preview failure and retains original JSON for manual and clipboard exports', async () => {
  const user = userEvent.setup()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  const source = ' \n1e400\t '
  render(<ResultPanel
    result={{ text: source, message: 'Original JSON.', jsonTree: { kind: 'number', raw: '1e400' } }}
    busy={false}
    glyph="{+}"
    placeholder="No tree"
    downloadName="jellybox-json-tree.json"
  />, { wrapper: WorkspaceNavigationProvider })
  const error = await screen.findByRole('alert')
  expect(error.textContent).toContain('Could not load the JSON tree preview')
  expect(document.activeElement).toBe(error)
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Original JSON' }).value).toBe(source)
  await user.click(screen.getByRole('button', { name: 'Copy' }))
  expect(clipboard).toHaveBeenLastCalledWith(source)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Download' }).disabled).toBe(false)
})
