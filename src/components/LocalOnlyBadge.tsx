import { useEffect, useRef, useState } from 'react'
import { useWorkspaceNavigation } from '../navigation'
import { Icon } from './Icon'

export function LocalOnlyBadge() {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  useWorkspaceNavigation(() => setOpen(false))

  function close() {
    setOpen(false)
    triggerRef.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    popoverRef.current?.focus()
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return <div className="local-only-status" ref={containerRef} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }}>
    <button ref={triggerRef} className="status-chip shell-status local-only-trigger" type="button"
      aria-haspopup="dialog" aria-expanded={open} aria-controls="local-processing-popover"
      onClick={() => setOpen((previous) => !previous)}>
      <Icon name="verified_user" size={16} /><span>Browser · Local only</span>
      <span className="local-only-chevron"><Icon name="expand_more" size={14} /></span>
    </button>
    <div ref={popoverRef} className="local-processing-popover" id="local-processing-popover"
      role="dialog" aria-labelledby="local-processing-heading" tabIndex={-1} hidden={!open} inert={!open}>
      <header>
        <h2 id="local-processing-heading">Processed in your browser</h2>
        <button className="icon-button" type="button" aria-label="Close local processing details" onClick={close}><Icon name="close" size={18} /></button>
      </header>
      <p>Browser tools process your inputs in this tab without uploading them.</p>
      <p>Text and results stay in memory. You can choose to keep original file copies in this browser.</p>
      <a className="text-button" data-workspace-navigation href="#settings/data" onClick={() => {
        setOpen(false)
        if (window.location.hash === '#settings/data') document.getElementById('data-heading')?.focus()
      }}>Local data settings<Icon name="arrow_forward" size={16} /></a>
    </div>
  </div>
}
