import { useCallback, useEffect, useRef, useState } from 'react'
import { CATEGORIES, TOOLS } from './tools/catalog'
import type { ToolId } from './tools/catalog'
import { loadPreferences, savePreferences } from './preferences'
import { Icon } from './components/Icon'
import { ToolWorkspace } from './components/ToolWorkspace'
import { FileWorkspace } from './components/FileWorkspace'
import { isFileTool } from './files/catalog'
import { CsvWorkspace } from './csv/CsvWorkspace'
import { isCsvTool } from './csv/catalog'
import { ImageWorkspace } from './components/ImageWorkspace'
import { isImageTool } from './images/catalog'
import { TextLabWorkspace } from './text-lab/TextLabWorkspace'
import { isTextLabTool } from './text-lab/catalog'
import { ArchiveWorkspace } from './archives/ArchiveWorkspace'
import { isArchiveTool } from './archives/catalog'
import { WorkspaceNavigationProvider } from './navigation'
import { NativePdfWorkspace } from './native-pdf/NativePdfWorkspace'
import { isNativePdfTool } from './native-pdf/catalog'
import type { NativeCleanupNotice } from './native-pdf/useNativePdfJob'

function activeTool() {
  const id = window.location.hash.slice(1) || 'json'
  return TOOLS.find((tool) => tool.id === id) ?? null
}

export default function App() {
  const [tool, setTool] = useState(activeTool)
  const [query, setQuery] = useState('')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [navigationOpen, setNavigationOpen] = useState(false)
  const [initialPreferences] = useState(loadPreferences)
  const [preferences, setPreferences] = useState(initialPreferences.preferences)
  const [storageNotice, setStorageNotice] = useState(initialPreferences.notice)
  const [nativeCleanup, setNativeCleanup] = useState<{ items: NativeCleanupNotice[]; olderUnconfirmed: boolean }>({ items: [], olderUnconfirmed: false })
  const searchRef = useRef<HTMLInputElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const reportNativeCleanup = useCallback((notice: NativeCleanupNotice) => {
    setNativeCleanup((previous) => {
      const items = previous.items.filter((item) => item.key !== notice.key)
      if (notice.state !== 'confirmed') items.push(notice)
      const displaced = items.length > 8 ? items.shift() : undefined
      return { items, olderUnconfirmed: previous.olderUnconfirmed || displaced?.state === 'unconfirmed' }
    })
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = preferences.theme
    const notice = savePreferences(preferences)
    if (notice) setStorageNotice(notice)
  }, [preferences])

  useEffect(() => {
    document.title = tool ? `${tool.name} | Jellybox` : 'Tool not found | Jellybox'
  }, [tool])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey
        && !(target instanceof HTMLElement && (target.matches('input, textarea, select') || target.isContentEditable))) {
        event.preventDefault()
        setNavigationOpen(true)
        window.requestAnimationFrame(() => searchRef.current?.focus())
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  function toggleFavorite(id: ToolId) {
    setPreferences((previous) => ({
      ...previous,
      favorites: previous.favorites.includes(id) ? previous.favorites.filter((favorite) => favorite !== id) : [...previous.favorites, id],
    }))
  }

  const normalizedQuery = query.trim().toLowerCase()
  const visibleTools = TOOLS.filter((item) =>
    (!favoritesOnly || preferences.favorites.includes(item.id))
    && `${item.name} ${item.description} ${item.category}`.toLowerCase().includes(normalizedQuery))
  const isFavorite = tool ? preferences.favorites.includes(tool.id) : false
  const nativeTool = tool && isNativePdfTool(tool)
  const cleanupUnconfirmed = nativeCleanup.olderUnconfirmed || nativeCleanup.items.some((item) => item.state === 'unconfirmed')

  return (
    <WorkspaceNavigationProvider onNavigate={() => {
      setTool(activeTool())
      setNavigationOpen(false)
      window.requestAnimationFrame(() => headingRef.current?.focus())
    }}>
    <div className="app-shell">
      <a className="skip-link" href="#main-content" onClick={(event) => {
        event.preventDefault()
        document.getElementById('main-content')?.focus()
      }}>Skip to workspace</a>

      <aside className={`sidebar${navigationOpen ? ' is-open' : ''}`} aria-label="Toolbox">
        <div className="brand-row">
          <a className="brand" href="#json" aria-label="Jellybox, open JSON workspace"><span className="brand-mark"><Icon name="box" /></span>Jellybox<span className="brand-period" aria-hidden="true">.</span></a>
          <button className="button mobile-tools" type="button" aria-expanded={navigationOpen} aria-controls="tool-navigation" onClick={() => setNavigationOpen((previous) => !previous)}><Icon name="menu" />Tools</button>
        </div>

        <div className="sidebar-tools" id="tool-navigation">
          <div className="search-field">
            <Icon name="search" />
            <input ref={searchRef} type="search" placeholder="Find a tool" aria-label="Find a tool" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
              if (event.key === 'Escape') setQuery('')
            }} />
            <kbd aria-hidden="true">/</kbd>
          </div>

          <div className="nav-filter" aria-label="Tool filter">
            <button type="button" aria-pressed={!favoritesOnly} onClick={() => setFavoritesOnly(false)}>All tools <span>{TOOLS.length}</span></button>
            <button type="button" aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly(true)}><Icon name="star" />Favorites</button>
          </div>

          <nav aria-label="Tools">
            {CATEGORIES.map((category) => {
              const items = visibleTools.filter((item) => item.category === category)
              return items.length > 0 && <div className="nav-group" key={category}>
                <h2>{category}</h2>
                {items.map((item) => <a className={`tool-link${tool?.id === item.id ? ' active' : ''}`} key={item.id} href={`#${item.id}`} aria-current={tool?.id === item.id ? 'page' : undefined} onClick={() => setNavigationOpen(false)}>
                  <span className="tool-glyph" aria-hidden="true">{item.glyph}</span>
                  <span>{item.name}</span>
                  {preferences.favorites.includes(item.id) && <span className="nav-favorite"><Icon name="star" /></span>}
                </a>)}
              </div>
            })}
            {!visibleTools.length && <div className="nav-empty">
              <strong>{favoritesOnly && !query ? 'No favorites yet' : 'No matching tools'}</strong>
              <p>{favoritesOnly && !query ? 'Open a tool and select Favorite to keep it here.' : 'Try a different search, or show all tools.'}</p>
              <button className="text-button" type="button" onClick={() => { setQuery(''); setFavoritesOnly(false) }}>Show all tools</button>
            </div>}
          </nav>
          <div className="sidebar-footer"><Icon name="shield" /><p>Browser tools stay local.<br />Native PDF uploads need consent.</p></div>
        </div>
      </aside>

      <main className="main-content" id="main-content" tabIndex={-1}>
        <div className="topbar">
          <span className="local-status"><span aria-hidden="true" />{nativeTool ? 'Processed on this server' : tool ? 'Local browser tool' : 'Jellybox workbench'}</span>
          <button className="button theme-button" type="button" onClick={() => setPreferences((previous) => ({ ...previous, theme: previous.theme === 'light' ? 'dark' : 'light' }))} aria-label={`Switch to ${preferences.theme === 'light' ? 'dark' : 'light'} theme`}><Icon name={preferences.theme === 'light' ? 'moon' : 'sun'} /><span>{preferences.theme === 'light' ? 'Dark' : 'Light'}</span></button>
        </div>

        {storageNotice && <p className="preference-notice" role="status">{storageNotice}</p>}
        {(nativeCleanup.items.length > 0 || nativeCleanup.olderUnconfirmed) && <section className="native-cleanup-notice" role={cleanupUnconfirmed ? 'alert' : 'status'} aria-label="Native PDF cleanup">
          <strong>{cleanupUnconfirmed ? 'Native PDF cleanup unconfirmed' : 'Native PDF cleanup pending'}</strong>
          <p>Cleanup is separate from stopping this tab&apos;s requests. Do not assume temporary server files were deleted until the server confirms cleanup. Expiry / server cleanup is a fallback; deletion is not secure erasure.</p>
          <ul>{nativeCleanup.items.map((item) => <li key={item.key}>
            <span>{item.state === 'pending' ? 'Waiting for server cleanup confirmation for a PDF action.' : 'Cleanup could not be confirmed for a PDF action.'}</span>
            {item.state === 'unconfirmed' && item.retry && <button className="button" type="button" onClick={item.retry}>Retry cleanup</button>}
            {item.state === 'unconfirmed' && <button className="text-button" type="button" onClick={() => setNativeCleanup((previous) => ({ ...previous, items: previous.items.filter((notice) => notice.key !== item.key) }))}>Dismiss notice</button>}
          </li>)}</ul>
          {nativeCleanup.olderUnconfirmed && <p>Earlier PDF cleanup also remains unconfirmed. <button className="text-button" type="button" onClick={() => setNativeCleanup((previous) => ({ ...previous, olderUnconfirmed: false }))}>Dismiss earlier notices</button></p>}
        </section>}

        {tool ? <div className="workspace">
          <header className="workspace-heading">
            <div className="workspace-title">
              <span className="workspace-glyph" aria-hidden="true">{tool.glyph}</span>
              <div><h1 ref={headingRef} tabIndex={-1}>{tool.name}</h1><p>{tool.description}</p></div>
            </div>
            <button className={`button favorite-button${isFavorite ? ' is-favorite' : ''}`} type="button" aria-pressed={isFavorite} aria-label={`${isFavorite ? 'Remove' : 'Add'} ${tool.name} ${isFavorite ? 'from' : 'to'} favorites`} onClick={() => toggleFavorite(tool.id)}><Icon name="star" /><span>{isFavorite ? 'Favorited' : 'Favorite'}</span></button>
          </header>
          {isNativePdfTool(tool) ? <NativePdfWorkspace tool={tool} reportCleanup={reportNativeCleanup} key={tool.id} />
            : isFileTool(tool) ? <FileWorkspace tool={tool} key={tool.id} />
            : isImageTool(tool) ? <ImageWorkspace tool={tool} key={tool.id} />
              : isCsvTool(tool) ? <CsvWorkspace tool={tool} key={tool.id} />
                : isTextLabTool(tool) ? <TextLabWorkspace tool={tool} key={tool.id} />
                  : isArchiveTool(tool) ? <ArchiveWorkspace tool={tool} key={tool.id} />
                    : <ToolWorkspace tool={tool} key={tool.id} />}
          <footer className="workspace-footer">
            <Icon name="shield" />
            <p>{nativeTool
              ? 'This native PDF workspace uploads only after fresh consent and its labelled server action. The action capability stays in tab memory, never in URLs or browser storage. Leaving requests server cleanup; unconfirmed cleanup stays visible above. Only theme and favorites use browser storage.'
              : 'This browser tool keeps content in this tab’s memory. It does not upload or save it. Native PDF tools are separately labelled server-processing workspaces. Only theme and favorites use browser storage. Switching tools clears your input and result.'}</p>
          </footer>
        </div> : <div className="not-found"><h1 ref={headingRef} tabIndex={-1}>Tool not found</h1><p>This Jellybox build contains {TOOLS.length} tools. Browser tools stay local; separately labelled native PDF tools upload only with consent. Choose one from the tool list.</p><a className="button primary" href="#json">Open JSON workspace<Icon name="arrow" /></a></div>}
      </main>
    </div>
    </WorkspaceNavigationProvider>
  )
}
