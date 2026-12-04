import { useCallback, useEffect, useRef, useState } from 'react'
import { CATEGORIES, CATEGORY_META, CATEGORY_ROUTES, TOOL_FORMATS, TOOL_ICONS, TOOLS } from './tools/catalog'
import type { Category, ToolId } from './tools/catalog'
import { loadPreferences, PREFERENCES_KEY, savePreferences } from './preferences'
import { Icon } from './components/Icon'
import { BrandMark } from './components/BrandMark'
import { HomeScreen } from './components/HomeScreen'
import { ShortcutsDialog } from './components/ShortcutsDialog'
import type { PasteHandoff } from './smart-paste/SmartPaste'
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
import { isNativePdfTool, NATIVE_PDF_TOOLS } from './native-pdf/catalog'
import type { NativeCleanupNotice } from './native-pdf/useNativePdfJob'
import { SettingsScreen } from './components/SettingsScreen'
import { AboutScreen } from './components/AboutScreen'
import { RecentScreen } from './components/RecentScreen'
import { RecipeWorkspace } from './recipes/RecipeWorkspace'
import { recipeHref, RECIPE_ROUTE } from './recipes/model'
import { clearRecipes, deleteRecipe, loadRecipeLibrary, RECIPE_STORAGE_KEY, saveRecipe } from './recipes/store'
import { SavedFilesProvider, useSavedFiles } from './saved-files/SavedFilesProvider'
import { useTheme } from './useTheme'
import type { Preferences } from './preferences'

function activeRoute() {
  const id = window.location.hash.slice(1)
  return {
    home: id === '' || id === 'home',
    settings: id === 'settings',
    about: id === 'about',
    recent: id === 'recent',
    recipe: id === RECIPE_ROUTE ? '' : id.startsWith(`${RECIPE_ROUTE}/`) ? id.slice(RECIPE_ROUTE.length + 1) || null : null,
    category: CATEGORIES.find((category) => CATEGORY_ROUTES[category] === id) ?? null,
    tool: TOOLS.find((tool) => tool.id === id) ?? null,
  }
}

export default function App() {
  return <SavedFilesProvider><AppShell /></SavedFilesProvider>
}

function AppShell() {
  const [route, setRoute] = useState<ReturnType<typeof activeRoute> & { paste?: PasteHandoff; file?: File }>(activeRoute)
  const pendingPaste = useRef<PasteHandoff | null>(null)
  const pendingFile = useRef<{ tool: ToolId; file: File } | null>(null)
  const { home: isHome, settings: isSettings, about: isAbout, recent: isRecent, recipe: recipeRoute, tool, category } = route
  const activeCategory = category ?? tool?.category
  const [query, setQuery] = useState('')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [expandedSuites, setExpandedSuites] = useState<readonly Category[]>(() => activeCategory ? [activeCategory] : [])
  const [navigationOpen, setNavigationOpen] = useState(false)
  const [initialPreferences] = useState(loadPreferences)
  const [preferences, setPreferences] = useState(initialPreferences.preferences)
  const [recipeLibrary, setRecipeLibrary] = useState(loadRecipeLibrary)
  const recipe = recipeLibrary.recipes.find((item) => item.id === recipeRoute)
  const resolvedTheme = useTheme(preferences.theme)
  const savedFiles = useSavedFiles()
  const [storageNotice, setStorageNotice] = useState(initialPreferences.notice)
  const preferenceReadNotice = useRef(initialPreferences.notice)
  const [preferenceBytes, setPreferenceBytes] = useState<number | null>(null)
  const [nativeCleanup, setNativeCleanup] = useState<{ items: NativeCleanupNotice[]; olderUnconfirmed: boolean }>({ items: [], olderUnconfirmed: false })
  const searchRef = useRef<HTMLInputElement>(null)
  const suitesRef = useRef<HTMLElement>(null)
  const shortcutsRef = useRef<HTMLDialogElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const focusFrame = useRef(0)
  const normalizedQuery = query.trim().toLowerCase()
  const reportNativeCleanup = useCallback((notice: NativeCleanupNotice) => {
    setNativeCleanup((previous) => {
      const items = previous.items.filter((item) => item.key !== notice.key)
      if (notice.state !== 'confirmed') items.push(notice)
      const displaced = items.length > 8 ? items.shift() : undefined
      return { items, olderUnconfirmed: previous.olderUnconfirmed || displaced?.state === 'unconfirmed' }
    })
  }, [])

  useEffect(() => () => window.cancelAnimationFrame(focusFrame.current), [])

  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === RECIPE_STORAGE_KEY || event.key === null) setRecipeLibrary(loadRecipeLibrary())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  // The keyed workspace owns its input after mounting; keep no shell copy for Back or Clear.
  useEffect(() => {
    if (route.paste || route.file) setRoute((current) => current === route ? { ...route, paste: undefined, file: undefined } : current)
  }, [route])

  useEffect(() => {
    setExpandedSuites(normalizedQuery || favoritesOnly ? CATEGORIES : activeCategory ? [activeCategory] : [])
  }, [activeCategory, route.tool, normalizedQuery, favoritesOnly])

  useEffect(() => {
    if (!tool) return
    const lastUsed = Date.now()
    setPreferences((previous) => ({
      ...previous,
      recentTools: [{ id: tool.id, lastUsed }, ...previous.recentTools.filter((item) => item.id !== tool.id)],
    }))
  }, [tool])

  useEffect(() => {
    const notice = savePreferences(preferences)
    if (preferences.theme !== initialPreferences.preferences.theme || preferences.favorites !== initialPreferences.preferences.favorites
      || preferences.explicitRunButton !== initialPreferences.preferences.explicitRunButton) {
      preferenceReadNotice.current = ''
    }
    setStorageNotice(notice || preferenceReadNotice.current)
    try {
      const saved = window.localStorage.getItem(PREFERENCES_KEY)
      setPreferenceBytes(saved ? (PREFERENCES_KEY.length + saved.length) * 2 : 0)
    } catch {
      setPreferenceBytes(null)
    }
  }, [preferences, initialPreferences])

  useEffect(() => {
    document.title = isHome ? 'Home | Jellybox' : isSettings ? 'Settings | Jellybox' : isAbout ? 'About | Jellybox' : isRecent ? 'Recent tools | Jellybox'
      : recipeRoute !== null ? `${recipe?.name ?? (recipeRoute === '' ? 'Build-A-Tool' : 'Saved tool not found')} | Jellybox`
        : category ? `${CATEGORY_META[category].label} | Jellybox` : tool ? `${tool.name} | Jellybox` : 'Tool not found | Jellybox'
  }, [isHome, isSettings, isAbout, isRecent, recipeRoute, recipe?.name, tool, category])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target
      if (event.defaultPrevented || event.isComposing || event.repeat || event.ctrlKey || event.metaKey || event.altKey
        || shortcutsRef.current?.open
        || (target instanceof HTMLElement && (target.matches('input, textarea, select') || target.isContentEditable))) return
      if (event.key === '/') {
        event.preventDefault()
        setNavigationOpen(true)
        window.requestAnimationFrame(() => searchRef.current?.focus())
      } else if (event.key === '?') {
        event.preventDefault()
        shortcutsRef.current?.showModal()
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

  function openPaste(paste: PasteHandoff) {
    pendingPaste.current = paste
    window.location.hash = paste.tool
  }

  function resetPreferences() {
    const defaults: Preferences = { theme: 'system', favorites: [], recentTools: [], explicitRunButton: false }
    const notice = savePreferences(defaults)
    setPreferences(defaults)
    setStorageNotice(notice)
    const errors = notice ? [`Preferences could not be reset in browser storage. ${notice}`] : []
    try {
      clearRecipes()
      setRecipeLibrary({ recipes: [], error: '' })
    } catch (failure) {
      errors.push(failure instanceof Error ? failure.message : 'Saved tools could not be deleted.')
    }
    if (errors.length) throw new Error(errors.join(' '))
  }

  const visibleTools = TOOLS.filter((item) =>
    (!favoritesOnly || preferences.favorites.includes(item.id))
    && `${item.name} ${item.description} ${item.category} ${CATEGORY_META[item.category].label}`.toLowerCase().includes(normalizedQuery))
  const isFavorite = tool ? preferences.favorites.includes(tool.id) : false
  const nativeTool = (tool && isNativePdfTool(tool)) || category === 'Native PDF (server)'
  const cleanupUnconfirmed = nativeCleanup.olderUnconfirmed || nativeCleanup.items.some((item) => item.state === 'unconfirmed')
  const suiteCount = activeCategory ? TOOLS.filter((item) => item.category === activeCategory).length : TOOLS.length
  const breadcrumb = isSettings ? 'Settings' : isAbout ? 'About' : isRecent ? 'Recent tools' : recipeRoute !== null ? 'Build-A-Tool'
    : `${activeCategory ? CATEGORY_META[activeCategory].label : 'All suites'} · ${suiteCount} ${suiteCount === 1 ? 'tool' : 'tools'}`

  return (
    <WorkspaceNavigationProvider onNavigate={() => {
      const next = activeRoute()
      const paste = pendingPaste.current
      const file = pendingFile.current
      pendingPaste.current = null
      pendingFile.current = null
      setRoute((current) => file && file.tool === next.tool?.id ? { ...next, file: file.file }
        : paste && paste.tool === next.tool?.id ? { ...next, paste }
          : current.home === next.home && current.settings === next.settings && current.about === next.about && current.recent === next.recent && current.recipe === next.recipe && current.category === next.category && current.tool === next.tool ? current : next)
      setNavigationOpen(false)
      window.cancelAnimationFrame(focusFrame.current)
      focusFrame.current = window.requestAnimationFrame(() => headingRef.current?.focus())
    }}>
    <div className="app-shell">
      <a className="skip-link" href="#main-content" onClick={(event) => {
        event.preventDefault()
        document.getElementById('main-content')?.focus()
      }}>Skip to workspace</a>

      <aside className={`sidebar${navigationOpen ? ' is-open' : ''}`} aria-label="Toolbox">
        <div className="brand-row">
          <a className="brand" data-workspace-navigation href="#home" aria-label="Jellybox home" onClick={() => setNavigationOpen(false)}><BrandMark /><span>Jellybox</span></a>
          <button className="icon-button mobile-tools" type="button" aria-expanded={navigationOpen} aria-controls="tool-navigation" onClick={() => setNavigationOpen((previous) => !previous)}><Icon name={navigationOpen ? 'close' : 'menu'} /><span>Tools</span></button>
        </div>

        <div className="sidebar-tools" id="tool-navigation">
          <div className="search-field">
            <Icon name="search" />
            <input ref={searchRef} type="search" placeholder="Find a tool" aria-label="Find a tool" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
              if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
              if (event.key === 'Escape') setQuery('')
              if (event.key === 'Enter' && normalizedQuery && !event.repeat) {
                const match = suitesRef.current?.querySelector<HTMLAnchorElement>('.suite-tools:not([inert]) .tool-link')
                if (match) {
                  event.preventDefault()
                  match.click()
                  if (match.getAttribute('aria-current') === 'page') headingRef.current?.focus()
                }
              }
            }} />
            <kbd aria-hidden="true">/</kbd>
          </div>

          <nav className="primary-nav" aria-label="Primary">
            <a className="rail-item" data-workspace-navigation href="#home" aria-current={isHome ? 'page' : undefined} onClick={() => setNavigationOpen(false)}><span className="rail-item-label"><Icon name="home" />Home</span></a>
            <a className="rail-item" data-workspace-navigation href="#recent" aria-current={isRecent ? 'page' : undefined}><span className="rail-item-label"><Icon name="history" />Recent</span><span className="rail-count" aria-hidden="true">{preferences.recentTools.length}</span></a>
            <a className="rail-item" data-workspace-navigation href={recipeHref()} aria-current={recipeRoute === '' ? 'page' : undefined} onClick={() => setNavigationOpen(false)}><span className="rail-item-label"><Icon name="schema" />Build-A-Tool</span></a>
            <button className="rail-item" type="button" aria-label="Favorites" aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly((previous) => !previous)}><span className="rail-item-label"><Icon name="star" filled={favoritesOnly} />Favorites</span><span className="rail-count" aria-hidden="true">{preferences.favorites.length}</span></button>
          </nav>

          <div className="suite-heading">
            <h2 className="mono-label" id="suite-heading">Tool suites</h2>
            <button className="text-button" type="button" aria-pressed={!favoritesOnly} onClick={() => setFavoritesOnly(false)}>All tools</button>
          </div>
          <nav ref={suitesRef} className="suite-navigation" aria-label="Tool suites">
            {CATEGORIES.map((category) => {
              const items = visibleTools.filter((item) => item.category === category)
              const meta = CATEGORY_META[category]
              const expanded = expandedSuites.includes(category)
              const suiteId = `suite-${category.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')}`
              return items.length > 0 && <div className="nav-group" key={category}>
                <div className={`suite-row${activeCategory === category ? ' active' : ''}`}>
                  <a className="rail-item suite-link" data-workspace-navigation href={`#${CATEGORY_ROUTES[category]}`}
                    aria-label={meta.label} aria-current={route.category === category ? 'page' : undefined} onClick={() => setNavigationOpen(false)}>
                    <span className="rail-item-label"><span className={`suite-icon tone-${meta.tone}`}><Icon name={meta.icon} /></span><span>{meta.label}</span></span>
                    <span className="rail-count" aria-hidden="true">{items.length}</span>
                  </a>
                  <button className="rail-item suite-button" type="button" aria-label={meta.label} aria-expanded={expanded} aria-controls={suiteId}
                    onClick={() => setExpandedSuites((previous) => previous.includes(category) ? previous.filter((suite) => suite !== category) : [...previous, category])}>
                    <span className="suite-chevron" aria-hidden="true"><Icon name="expand_more" size={16} /></span>
                  </button>
                </div>
                <ul className="suite-tools" id={suiteId} inert={!expanded} aria-hidden={!expanded}>
                  {items.map((item) => <li key={item.id}><a className={`tool-link${tool?.id === item.id ? ' active' : ''}`} data-workspace-navigation href={`#${item.id}`} aria-current={tool?.id === item.id ? 'page' : undefined} onClick={() => setNavigationOpen(false)}>
                    <span>{item.name}</span>
                    {preferences.favorites.includes(item.id) && <span className="nav-favorite"><Icon name="star" filled size={14} /></span>}
                  </a></li>)}
                </ul>
              </div>
            })}
            {!visibleTools.length && <div className="nav-empty">
              <strong>{favoritesOnly && !normalizedQuery ? 'No favorites yet' : 'No matching tools'}</strong>
              <p>{favoritesOnly && !normalizedQuery ? 'Open a tool and select Favorite to keep it here.' : 'Try a different search, or show all tools.'}</p>
              <button className="text-button" type="button" onClick={() => { setQuery(''); setFavoritesOnly(false) }}>Show all tools</button>
            </div>}
          </nav>
          <footer className="sidebar-footer">
            <div className="sidebar-utilities" role="group" aria-label="Utilities">
              <a className="rail-item" data-workspace-navigation href="#about" aria-current={isAbout ? 'page' : undefined} onClick={() => setNavigationOpen(false)}><span className="rail-item-label"><Icon name="info" />About</span></a>
              <button className="rail-item" type="button" aria-haspopup="dialog" onClick={() => shortcutsRef.current?.showModal()}><span className="rail-item-label"><Icon name="keyboard" />Shortcuts</span><kbd aria-hidden="true">?</kbd></button>
              <a className="rail-item" data-workspace-navigation href="#settings" aria-current={isSettings ? 'page' : undefined}><span className="rail-item-label"><Icon name="tune" />Settings</span></a>
            </div>
            <p className="sidebar-privacy">Browser tools process inputs locally. File copies are optional in Settings. The {NATIVE_PDF_TOOLS.length} native PDF tools send files to this Jellybox server only after consent.</p>
          </footer>
        </div>
      </aside>

      <ShortcutsDialog ref={shortcutsRef} />
      <div className="main-column">
        <header className="topbar" aria-label="Workspace status">
          <div className="topbar-location">
            {!isHome && <><a className="topbar-home mono-label" data-workspace-navigation href="#home" aria-label="Back to Home"><Icon name="arrow_back" size={16} /><span>Home</span></a><span className="topbar-separator" aria-hidden="true">|</span></>}
            <span className="topbar-breadcrumb mono-label">{breadcrumb}</span>
          </div>
          <div className="topbar-actions">
            <span className="status-chip shell-status" title={nativeTool ? 'Native PDF files upload to this Jellybox server only after fresh consent and the labelled server action.' : 'Browser tools process inputs locally without uploading them. Optional file copies are managed in Settings.'}><Icon name={nativeTool ? 'upload_file' : 'verified_user'} size={16} /><span>{nativeTool ? 'Processed on this server' : 'Browser · Local only'}</span></span>
            <button className="icon-button theme-button" type="button" onClick={() => setPreferences((previous) => ({ ...previous, theme: resolvedTheme === 'light' ? 'dark' : 'light' }))} aria-label={`Switch to ${resolvedTheme === 'light' ? 'dark' : 'light'} theme`}><Icon name={resolvedTheme === 'light' ? 'dark_mode' : 'light_mode'} /></button>
          </div>
        </header>

        <main className="main-content" id="main-content" tabIndex={-1}>
          {storageNotice && <p className="preference-notice" role="status">{storageNotice}</p>}
          {(isHome || recipeRoute !== null) && recipeLibrary.error && <p className="preference-notice" role="alert">{recipeLibrary.error}</p>}
          {!isSettings && savedFiles?.notice && <p className="preference-notice" role="alert">{savedFiles.notice} <a data-workspace-navigation href="#settings">Manage saved files</a></p>}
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

          {isSettings ? <SettingsScreen preferences={preferences} preferenceBytes={preferenceBytes} onTheme={(theme) => setPreferences((previous) => ({ ...previous, theme }))}
            onExplicitRunButton={(explicitRunButton) => setPreferences((previous) => ({ ...previous, explicitRunButton }))}
            onReset={resetPreferences} headingRef={headingRef} onOpenFile={(id, file) => {
              pendingFile.current = { tool: id, file }
              window.location.hash = id
            }} />
            : isAbout ? <AboutScreen headingRef={headingRef} />
              : isRecent ? <RecentScreen recentTools={preferences.recentTools} headingRef={headingRef} />
              : recipeRoute !== null ? recipeRoute === '' || recipe ? <RecipeWorkspace key={recipeRoute} initialRecipe={recipe} headingRef={headingRef}
                onSave={(name, steps, previous) => {
                  const saved = saveRecipe(name, steps, previous)
                  setRecipeLibrary({ recipes: saved.recipes, error: '' })
                  return saved.recipe
                }} onDelete={(item) => {
                  const recipes = deleteRecipe(item)
                  window.location.hash = 'home'
                  setRecipeLibrary({ recipes, error: '' })
                }} /> : <div className="not-found">
                <h1 ref={headingRef} tabIndex={-1}>Saved tool not found</h1>
                <p>Saved tools are available only in the browser profile where they were created.</p>
                <a className="button primary" data-workspace-navigation href="#home">Back to Home</a>
              </div>
              : isHome || category ? <HomeScreen key={category ?? 'home'} category={category ?? undefined} favorites={preferences.favorites}
                savedTools={isHome && !recipeLibrary.error ? recipeLibrary.recipes : undefined} onToggleFavorite={toggleFavorite} onOpenPaste={openPaste}
                headingRef={headingRef} /> : tool ? <div className="workspace">
            <header className="workspace-heading">
              <div className="workspace-heading-top">
                <a className="badge workspace-suite" data-workspace-navigation href={`#${CATEGORY_ROUTES[tool.category]}`}>{CATEGORY_META[tool.category].label}</a>
                <button className={`button favorite-button${isFavorite ? ' is-favorite' : ''}`} type="button" aria-pressed={isFavorite} aria-label={`${isFavorite ? 'Remove' : 'Add'} ${tool.name} ${isFavorite ? 'from' : 'to'} favorites`} onClick={() => toggleFavorite(tool.id)}><Icon name="star" filled={isFavorite} /><span>{isFavorite ? 'Favorited' : 'Favorite'}</span></button>
              </div>
              <div className="workspace-title">
                <span className="workspace-glyph" aria-hidden="true"><Icon name={TOOL_ICONS[tool.id]} size={28} /></span>
                <h1 ref={headingRef} tabIndex={-1}>{tool.name}</h1>
                <p>{tool.description}</p>
                <div className="workspace-formats" role="group" aria-label="Formats">{TOOL_FORMATS[tool.id].map((format) => <span className="workspace-format mono-label" key={format}>{format}</span>)}</div>
              </div>
            </header>
            {isNativePdfTool(tool) ? <NativePdfWorkspace tool={tool} reportCleanup={reportNativeCleanup} key={tool.id} />
              : isFileTool(tool) ? <FileWorkspace tool={tool} initialFile={route.file} key={tool.id} />
              : isImageTool(tool) ? <ImageWorkspace tool={tool} initialFile={route.file} key={tool.id} />
                : isCsvTool(tool) ? <CsvWorkspace tool={tool} initialFile={route.file ?? (route.paste?.tool === 'csv' ? route.paste.file : undefined)} key={tool.id} />
                  : isTextLabTool(tool) ? <TextLabWorkspace tool={tool} explicitRunButton={preferences.explicitRunButton} key={tool.id} />
                    : isArchiveTool(tool) ? <ArchiveWorkspace tool={tool} initialFile={route.file} key={tool.id} />
                      : <ToolWorkspace tool={tool} explicitRunButton={preferences.explicitRunButton} key={tool.id} initialPaste={route.paste?.tool === tool.id ? route.paste : undefined}
                        onOpenCsvAlternative={(text) => openPaste({ tool: 'json-csv', text })} />}
            <footer className="workspace-footer">
              <Icon name="shield" />
              <p>{nativeTool
                ? 'This native PDF workspace uploads only after fresh consent and its labelled server action. Its files and action capability are never saved in browser storage. Leaving requests server cleanup; unconfirmed cleanup stays visible above. Saved browser-tool files are managed separately in Settings.'
                : 'This browser tool processes content in this tab without uploading it. Text inputs and generated outputs are not saved. Original file inputs are saved only if automatic saving is on in Settings. Switching tools clears the workspace, but saved copies remain until deleted or removed by retention limits or browser cleanup.'}</p>
            </footer>
          </div> : <div className="not-found"><h1 ref={headingRef} tabIndex={-1}>Tool not found</h1><p>This Jellybox build contains {TOOLS.length} tools. Browser tools process inputs locally; the {NATIVE_PDF_TOOLS.length} native PDF tools send files to this Jellybox server only after consent. Choose a tool or return to Home.</p><div className="not-found-actions"><a className="button primary" data-workspace-navigation href="#home"><Icon name="home" />Back to Home</a><a className="button" data-workspace-navigation href="#json">Open JSON workspace<Icon name="arrow_forward" /></a></div></div>}
        </main>
      </div>
    </div>
    </WorkspaceNavigationProvider>
  )
}
