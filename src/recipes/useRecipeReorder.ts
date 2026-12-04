import { useLayoutEffect, useRef } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

const DRAG_THRESHOLD = 6
const SCROLL_EDGE = 48
type Positions = Map<HTMLLIElement, number>

function rows(list: HTMLOListElement) {
  return Array.from(list.children).filter((child) => child instanceof HTMLLIElement)
}

function positions(list: HTMLOListElement): Positions {
  return new Map(rows(list).map((row) => [row, row.getBoundingClientRect().top + window.scrollY]))
}

function dropIndex(items: HTMLLIElement[], from: number, y: number) {
  let to = from
  for (const [index, row] of items.entries()) {
    const midpoint = row.offsetTop + row.offsetHeight / 2
    if (index < from && y < midpoint) return index
    if (index > from && y > midpoint) to = index
  }
  return to
}

export function useRecipeReorder(onMove: (from: number, to: number) => void) {
  const listRef = useRef<HTMLOListElement>(null)
  const pending = useRef<Positions | null>(null)
  const pendingFocus = useRef<HTMLElement | null>(null)
  const animations = useRef(new WeakMap<HTMLLIElement, Animation>())
  const active = useRef<((settle: boolean) => void) | null>(null)

  function cancelDrag() {
    active.current?.(false)
  }

  function settle(before: Positions) {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    for (const [row, top] of before) {
      if (!row.isConnected || typeof row.animate !== 'function') continue
      const shift = top - (row.getBoundingClientRect().top + window.scrollY)
      if (Math.abs(shift) < 1) continue
      animations.current.set(row, row.animate([
        { transform: `translateY(${shift}px)` }, { transform: 'translateY(0)' },
      ], { duration: 180, easing: 'cubic-bezier(0.2, 0, 0, 1)' }))
    }
  }

  useLayoutEffect(() => {
    if (!pending.current) return
    const before = pending.current
    pending.current = null
    const focus = pendingFocus.current
    pendingFocus.current = null
    if (focus?.isConnected && document.activeElement === document.body) focus.focus({ preventScroll: true })
    settle(before)
  })

  useLayoutEffect(() => () => active.current?.(false), [])

  function move(from: number, to: number) {
    const list = listRef.current
    if (!list || to < 0 || to >= list.children.length || to === from) return
    cancelDrag()
    const focused = document.activeElement
    if (focused instanceof HTMLElement && list.contains(focused)) pendingFocus.current = focused
    pending.current = positions(list)
    for (const row of pending.current.keys()) animations.current.get(row)?.cancel()
    onMove(from, to)
  }

  function startDrag(event: ReactPointerEvent<HTMLSpanElement>, from: number) {
    const list = listRef.current
    const handle: HTMLSpanElement = event.currentTarget
    if (!list || list.children.length < 2 || active.current || !event.isPrimary || event.button !== 0
      || typeof handle.setPointerCapture !== 'function') return
    const items = rows(list)
    const lifted = items[from]
    if (!lifted) return

    event.preventDefault()
    handle.setPointerCapture(event.pointerId)
    const { pointerId, clientY: startY } = event
    const startOffset = startY - list.getBoundingClientRect().top
    const listeners = new AbortController()
    let frame = 0
    let x = event.clientX
    let y = startY
    let target = from
    let dragging = false

    function finish(animate: boolean, to = from) {
      active.current = null
      listeners.abort()
      window.cancelAnimationFrame(frame)
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId)
      if (!dragging || !list) return
      const before = animate ? positions(list) : null
      delete list.dataset.reordering
      for (const row of items) {
        row.style.removeProperty('transform')
        delete row.dataset.lifted
      }
      if (to !== from) {
        pending.current = before
        onMove(from, to)
      } else if (before) settle(before)
    }

    function preview() {
      frame = 0
      if (!list || !lifted) return
      const bounds = list.getBoundingClientRect()
      const inside = x >= bounds.left && x <= bounds.right
      // Use untransformed row offsets so moving a neighbor does not move its hit boundary.
      const next = inside ? dropIndex(items, from, y - bounds.top) : from
      if (target !== next) {
        target = next
        const distance = lifted.offsetHeight + (Number.parseFloat(getComputedStyle(list).rowGap) || 0)
        for (const [index, row] of items.entries()) {
          if (row === lifted) continue
          const shift = from < index && index <= target ? -distance : target <= index && index < from ? distance : 0
          row.style.transform = shift ? `translateY(${shift}px)` : ''
        }
      }
      lifted.style.transform = `translateY(${y - bounds.top - startOffset}px)`

      const direction = !inside ? 0
        : y < SCROLL_EDGE && bounds.top < 0 ? -1
          : y > window.innerHeight - SCROLL_EDGE && bounds.bottom > window.innerHeight ? 1 : 0
      if (direction) {
        const previous = window.scrollY
        window.scrollBy({ top: direction * 12, behavior: 'instant' })
        if (window.scrollY !== previous) frame = window.requestAnimationFrame(preview)
      }
    }

    function update(pointer: PointerEvent) {
      if (pointer.pointerId !== pointerId || !list || !lifted) return
      if (pointer.pointerType === 'mouse' && !(pointer.buttons & 1)) {
        finish(true)
        return
      }
      x = pointer.clientX
      y = pointer.clientY
      if (!dragging) {
        if (Math.abs(y - startY) < DRAG_THRESHOLD) return
        dragging = true
        for (const row of items) animations.current.get(row)?.cancel()
        list.dataset.reordering = ''
        lifted.dataset.lifted = ''
      }
      if (!frame) frame = window.requestAnimationFrame(preview)
    }

    active.current = finish
    const options = { signal: listeners.signal, capture: true }
    window.addEventListener('pointermove', update, options)
    window.addEventListener('pointerup', (pointer) => {
      if (pointer.pointerId !== pointerId) return
      const bounds = list.getBoundingClientRect()
      const inside = pointer.clientX >= bounds.left && pointer.clientX <= bounds.right
        && pointer.clientY >= bounds.top && pointer.clientY <= bounds.bottom
      finish(true, inside ? dropIndex(items, from, pointer.clientY - bounds.top) : from)
    }, options)
    function cancelPointer(pointer: PointerEvent) {
      if (pointer.pointerId === pointerId) finish(true)
    }
    window.addEventListener('pointercancel', cancelPointer, options)
    handle.addEventListener('lostpointercapture', cancelPointer, options)
    window.addEventListener('keydown', (key) => {
      if (key.key === 'Escape') {
        key.preventDefault()
        finish(true)
      }
    }, options)
    window.addEventListener('blur', () => finish(false), options)
  }

  return { listRef, move, startDrag, cancelDrag }
}
