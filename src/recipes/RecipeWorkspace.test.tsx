// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../App'
import { runRecipe } from './core'
import { recipeHref } from './model'
import { stepStage } from './protocol'
import type { RecipeWorkerRequest, RecipeWorkerResponse } from './protocol'
import { RECIPE_STORAGE_KEY, saveRecipe } from './store'

class RecipeWorker {
  onmessage: ((event: MessageEvent<RecipeWorkerResponse>) => void) | null = null
  terminate() {}

  postMessage(request: RecipeWorkerRequest) {
    const { id, tool } = request
    const emit = (data: RecipeWorkerResponse) => this.onmessage?.(new MessageEvent('message', { data }))
    void runRecipe(request, {
      onStep: (index) => emit({ id, tool, kind: 'stage', stage: stepStage(index) }),
      onIntermediate: (progress) => emit({ id, tool, kind: 'progress', progress }),
    }).then(
      (result) => emit({ id, tool, kind: 'result', result }),
      (failure: Error) => emit({ id, tool, kind: 'error', message: failure.message }),
    )
  }
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('BroadcastChannel', undefined)
  vi.stubGlobal('Worker', RecipeWorker)
  window.history.replaceState(null, '', '/#home')
  window.localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('reorders and runs a recipe, persists only its definition, and reopens it after reload', async () => {
  const user = userEvent.setup()
  const app = render(<App />)
  await user.click(screen.getByRole('link', { name: 'Create a tool' }))
  await screen.findByRole('heading', { name: 'Build-A-Tool', level: 1 })

  for (const step of ['Minify JSON', 'Sort JSON keys', 'YAML to JSON']) {
    await user.click(screen.getByRole('button', { name: 'Add step' }))
    await user.type(screen.getByRole('searchbox', { name: 'Find a recipe step' }), step)
    await user.click(screen.getByRole('button', { name: step }))
  }
  await user.click(screen.getByRole('button', { name: 'Move step 3 up' }))
  await user.click(screen.getByRole('button', { name: 'Move step 2 up' }))
  await user.click(screen.getByRole('button', { name: 'Move step 3 up' }))
  await user.type(screen.getByRole('textbox', { name: 'Input' }), 'z: 1\na: 2')
  await user.click(screen.getByRole('button', { name: 'Run recipe' }))
  expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe('{"a":2,"z":1}')
  await user.type(screen.getByRole('textbox', { name: 'Tool name' }), 'Normalize YAML')
  await user.click(screen.getByRole('button', { name: 'Save tool' }))
  const stored = JSON.parse(window.localStorage.getItem(RECIPE_STORAGE_KEY) ?? 'null')
  expect(stored).toEqual({ version: 1, recipes: [{
    id: expect.any(String),
    name: 'Normalize YAML',
    steps: [{ operation: 'yaml-to-json' }, { operation: 'json-sort' }, { operation: 'json-minify' }],
  }] })

  app.unmount()
  window.history.replaceState(null, '', '/#home')
  render(<App />)
  await user.click(within(screen.getByRole('region', { name: 'My Tools' })).getByRole('link', { name: 'Open Normalize YAML' }))
  await screen.findByRole('heading', { name: 'Normalize YAML', level: 1 })
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Input' }).value).toBe('')
  expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  await user.type(screen.getByRole('textbox', { name: 'Input' }), '[[broken')
  await user.click(screen.getByRole('button', { name: 'Run recipe' }))
  const alert = await screen.findByText(/Step 1: YAML to JSON\./)
  const firstStep = screen.getByRole('heading', { name: 'YAML to JSON' }).closest('li')
  expect(alert.closest('li')).toBe(firstStep)
  expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
})

it('edits a saved step and name without creating a new tool, then deletes only after confirmation', async () => {
  const user = userEvent.setup()
  const { recipe } = saveRecipe('Original', [{ operation: 'case', mode: 'lower' }], null)
  window.history.replaceState(null, '', `/${recipeHref(recipe.id)}`)
  render(<App />)
  const name = screen.getByRole('textbox', { name: 'Tool name' })
  await user.clear(name)
  await user.type(name, 'Renamed')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Convert to' }), 'upper')
  await user.click(screen.getByRole('button', { name: 'Save tool' }))
  await screen.findByRole('heading', { name: 'Renamed', level: 1 })
  expect(JSON.parse(window.localStorage.getItem(RECIPE_STORAGE_KEY) ?? 'null')).toEqual({
    version: 1, recipes: [{ id: recipe.id, name: 'Renamed', steps: [{ operation: 'case', mode: 'upper' }] }],
  })
  await user.click(screen.getByRole('button', { name: 'Delete tool' }))
  await user.click(screen.getByRole('button', { name: 'Keep tool' }))
  expect(screen.queryByRole('button', { name: 'Delete saved tool' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Delete tool' }))
  await user.click(screen.getByRole('button', { name: 'Delete saved tool' }))
  await screen.findByRole('heading', { name: 'Browser workbench', level: 1 })
  expect(screen.queryByRole('link', { name: 'Open Renamed' })).toBeNull()
})

it('commits a drag across steps only on an in-list drop', async () => {
  const user = userEvent.setup()
  const { recipe } = saveRecipe('Drag recipe', [
    { operation: 'json-minify' }, { operation: 'yaml-to-json' }, { operation: 'json-sort' },
  ], null)
  window.history.replaceState(null, '', `/${recipeHref(recipe.id)}`)
  render(<App />)
  const region = within(screen.getByRole('region', { name: 'Recipe steps' }))
  const list = region.getByRole('list')
  const order = () => region.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent?.trim().slice(2))
  const original = ['Minify JSON', 'YAML to JSON', 'Sort JSON keys']
  vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 0, 250, 150))
  region.getAllByRole('listitem').forEach((row, index) => {
    Object.defineProperties(row, { offsetTop: { value: index * 50 }, offsetHeight: { value: 50 } })
  })
  const handle = region.getAllByTitle('Drag to reorder')[0]!
  Object.assign(handle, { setPointerCapture: vi.fn(), hasPointerCapture: () => true, releasePointerCapture: vi.fn() })
  const start = { clientX: 20, clientY: 15, pointerId: 1, isPrimary: true, button: 0, buttons: 1 }

  fireEvent.pointerDown(handle, start)
  fireEvent.pointerMove(handle, { ...start, clientY: 140 })
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(order()).toEqual(original)

  fireEvent.pointerDown(handle, start)
  fireEvent.pointerMove(handle, { ...start, clientX: 300, clientY: 140 })
  fireEvent.pointerUp(handle, { ...start, clientX: 300, clientY: 140 })
  expect(order()).toEqual(original)

  fireEvent.pointerDown(handle, { ...start, pointerType: 'touch' })
  const destination = region.getAllByRole('listitem')[2]!
  fireEvent.pointerMove(destination, { ...start, clientY: 140, pointerType: 'touch' })
  expect(order()).toEqual(original)
  fireEvent.pointerUp(destination, { ...start, clientY: 140, pointerType: 'touch' })
  expect(order()).toEqual(['YAML to JSON', 'Sort JSON keys', 'Minify JSON'])
  expect(region.getByRole('status').textContent).toBe('Minify JSON moved to step 3 of 3.')
  await user.click(screen.getByRole('button', { name: 'Save tool' }))
  expect(JSON.parse(window.localStorage.getItem(RECIPE_STORAGE_KEY) ?? 'null').recipes[0].steps)
    .toEqual([{ operation: 'yaml-to-json' }, { operation: 'json-sort' }, { operation: 'json-minify' }])
})

it('shows full outputs in order only when Debug is enabled for the run, without saving them', async () => {
  const user = userEvent.setup()
  const { recipe } = saveRecipe('Trace recipe', [
    { operation: 'case', mode: 'upper' }, { operation: 'url-encode' }, { operation: 'url-decode' },
  ], null)
  window.history.replaceState(null, '', `/${recipeHref(recipe.id)}`)
  const stored = window.localStorage.getItem(RECIPE_STORAGE_KEY)
  render(<App />)
  const input = screen.getByRole('textbox', { name: 'Input' })
  const value = 'a b'.repeat(2_000)
  fireEvent.change(input, { target: { value } })
  await user.click(screen.getByRole('button', { name: 'Run recipe' }))
  expect((await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' })).value).toBe(value.toUpperCase())
  expect(screen.queryByRole('list', { name: 'Debug trace' })).toBeNull()

  const debug = screen.getByRole('checkbox', { name: 'Debug' })
  await user.click(debug)
  expect(screen.queryByRole('list', { name: 'Debug trace' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Run recipe' }))
  const trace = within(await screen.findByRole('list', { name: 'Debug trace' }))
  expect(trace.getAllByRole('listitem')).toHaveLength(3)
  expect(trace.getByRole<HTMLTextAreaElement>('textbox', { name: 'Step 1: Case converter' }).value).toBe(value.toUpperCase())
  expect(trace.getByRole<HTMLTextAreaElement>('textbox', { name: 'Step 2: URL component encode' }).value).toBe('A%20B'.repeat(2_000))
  expect(trace.getByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' }).value).toBe(value.toUpperCase())
  expect(window.localStorage.getItem(RECIPE_STORAGE_KEY)).toBe(stored)
  await user.click(debug)
  expect(screen.queryByRole('list', { name: 'Debug trace' })).toBeNull()
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Result text' }).value).toBe(value.toUpperCase())
})

it('keeps completed debug steps on failure and clears them when the input changes', async () => {
  const user = userEvent.setup()
  const { recipe } = saveRecipe('Failed trace', [
    { operation: 'case', mode: 'upper' }, { operation: 'yaml-to-json' }, { operation: 'json-minify' },
  ], null)
  window.history.replaceState(null, '', `/${recipeHref(recipe.id)}`)
  render(<App />)
  const input = screen.getByRole('textbox', { name: 'Input' })
  fireEvent.change(input, { target: { value: '[broken' } })
  await user.click(screen.getByRole('checkbox', { name: 'Debug' }))
  await user.click(screen.getByRole('button', { name: 'Run recipe' }))
  const trace = within(await screen.findByRole('list', { name: 'Debug trace' }))
  expect(trace.getByRole<HTMLTextAreaElement>('textbox', { name: 'Step 1: Case converter' }).value).toBe('[BROKEN')
  expect(trace.getByText('Step 2: YAML to JSON')).toBeTruthy()
  expect(trace.getByText(/No final output/)).toBeTruthy()
  expect(trace.getAllByRole('listitem')).toHaveLength(2)
  expect(screen.queryByRole('textbox', { name: 'Result text' })).toBeNull()
  fireEvent.change(input, { target: { value: 'ready: true' } })
  expect(screen.queryByRole('list', { name: 'Debug trace' })).toBeNull()
})
