import { useRef, useState } from 'react'
import type { Ref } from 'react'
import {
  CATEGORIES, CATEGORY_META, FEATURED_TOOL_IDS, QUICK_LAUNCH_TOOL_IDS, TOOLS, TOOL_FORMATS, TOOL_ICONS,
} from '../tools/catalog'
import type { Category, Tool, ToolId } from '../tools/catalog'
import { NATIVE_PDF_TOOLS } from '../native-pdf/catalog'
import { Icon } from './Icon'

export interface HomeScreenProps {
  favorites: readonly ToolId[]
  onToggleFavorite: (id: ToolId) => void
  headingRef?: Ref<HTMLHeadingElement>
}

const FEATURED_TOOLS = FEATURED_TOOL_IDS.flatMap((id) => TOOLS.filter((tool) => tool.id === id))
const QUICK_LAUNCH_TOOLS = QUICK_LAUNCH_TOOL_IDS.flatMap((id) => TOOLS.filter((tool) => tool.id === id))

function ToolIcon({ tool }: { tool: Tool }) {
  return <span className="home-tool-icon" data-tone={CATEGORY_META[tool.category].tone}>
    <Icon name={TOOL_ICONS[tool.id]} />
  </span>
}

function ToolPreview({ id }: { id: ToolId }) {
  switch (id) {
    case 'json':
      return <div className="home-preview home-preview-json" aria-hidden="true">
        <code className="home-preview-code">{'{"id":1,"ok":true}'}</code>
        <Icon name="arrow_forward" size={16} />
        <pre className="home-preview-code home-preview-output">{'{\n  "id": 1,\n  "ok": true\n}'}</pre>
      </div>
    case 'csv':
      return <div className="home-preview home-preview-csv" aria-hidden="true">
        <table>
          <thead><tr><th>id</th><th>name</th><th>active</th></tr></thead>
          <tbody>
            <tr><td>1</td><td>Ada</td><td>true</td></tr>
            <tr><td>2</td><td>Lin</td><td>false</td></tr>
          </tbody>
        </table>
      </div>
    case 'diff':
      return <div className="home-preview home-preview-diff" aria-hidden="true">
        <div className="home-preview-removed">- timeout_ms: 3000</div>
        <div className="home-preview-added">+ timeout_ms: 5000</div>
      </div>
    default:
      return null
  }
}

function ToolCard({ tool, featured = false, favorite = false, onToggleFavorite }: {
  tool: Tool
  featured?: boolean
  favorite?: boolean
  onToggleFavorite?: (id: ToolId) => void
}) {
  const headingId = `home-${featured ? 'featured' : 'tool'}-${tool.id}`
  return <article className={`card home-tool-card${featured ? ' home-featured-card' : ''}`} aria-labelledby={headingId}>
    {featured && <>
      <header className="home-featured-meta">
        <span className="mono-label">{CATEGORY_META[tool.category].label}</span>
        <span className="mono-label home-featured-label">Featured</span>
      </header>
      <ToolPreview id={tool.id} />
    </>}
    <div className="home-card-copy">
      <div className="home-card-title">
        {featured && <ToolIcon tool={tool} />}
        <h3 id={headingId}>{tool.name}</h3>
      </div>
      <p className="home-tool-description">{tool.description}</p>
    </div>
    <footer className="home-card-footer">
      <span className="home-formats">{TOOL_FORMATS[tool.id].join(' · ')}</span>
      <div className="home-card-actions">
        <a className="home-open-link" data-workspace-navigation href={`#${tool.id}`} aria-label={`Open ${tool.name}`}>
          OPEN <span aria-hidden="true">→</span>
        </a>
        {onToggleFavorite && <button
          className="icon-button home-favorite"
          type="button"
          aria-pressed={favorite}
          aria-label={`${favorite ? 'Remove' : 'Add'} ${tool.name} ${favorite ? 'from' : 'to'} favorites`}
          onClick={() => onToggleFavorite(tool.id)}
        ><Icon name="star" filled={favorite} /></button>}
      </div>
    </footer>
  </article>
}

export function HomeScreen({ favorites, onToggleFavorite, headingRef }: HomeScreenProps) {
  const [query, setQuery] = useState('')
  const [suite, setSuite] = useState<Category | 'all'>('all')
  const [sort, setSort] = useState<'recommended' | 'name'>('recommended')
  const filterRef = useRef<HTMLInputElement>(null)
  const normalizedQuery = query.trim().toLowerCase()
  const visibleTools = TOOLS.filter((tool) =>
    (suite === 'all' || tool.category === suite)
    && `${tool.name} ${tool.description} ${tool.category} ${CATEGORY_META[tool.category].label} ${TOOL_FORMATS[tool.id].join(' ')}`
      .toLowerCase().includes(normalizedQuery))

  if (sort === 'name') {
    visibleTools.sort((left, right) => {
      const a = left.name.toLowerCase()
      const b = right.name.toLowerCase()
      return a < b ? -1 : a > b ? 1 : 0
    })
  }

  function clearFilters() {
    setQuery('')
    setSuite('all')
    setSort('recommended')
    filterRef.current?.focus()
  }

  return <div className="home">
    <section className="home-hero" aria-labelledby="home-heading">
      <div className="home-intro">
        <div className="home-hero-badges">
          <span className="badge home-local-badge">Local toolbox</span>
          <span className="home-network-note">Browser inputs stay in this tab</span>
        </div>
        <h1 id="home-heading" ref={headingRef} tabIndex={-1}>Browser workbench</h1>
        <p className="home-hero-description">{TOOLS.length - NATIVE_PDF_TOOLS.length} browser tools keep inputs in this tab. The {NATIVE_PDF_TOOLS.length} native PDF tools send files to this Jellybox server only after consent.</p>
        <div className="home-hero-meta">
          <span className="home-tool-count">{TOOLS.length} tools</span>
          <span className="home-run-note"><Icon name="memory" size={16} />Browser tools run in this tab</span>
        </div>
      </div>
      <div className="home-paste" role="group" aria-labelledby="home-paste-title" aria-describedby="home-paste-description">
        <div className="home-paste-heading">
          <span className="mono-label home-paste-title" id="home-paste-title">Smart paste router</span>
          <span className="badge badge-soon">Soon</span>
        </div>
        <p className="home-tool-description" id="home-paste-description">Coming soon: paste JSON, CSV, or a JWT to jump to the matching workspace.</p>
        <div className="home-paste-actions">
          <button className="button primary" type="button" disabled aria-describedby="home-paste-description">
            <Icon name="content_paste" />Paste payload
          </button>
          <button className="button" type="button" disabled aria-describedby="home-paste-description">Load sample</button>
        </div>
      </div>
    </section>

    <section className="home-section" aria-labelledby="home-featured-heading">
      <div className="section-header"><h2 id="home-featured-heading">Featured tools</h2></div>
      <div className="home-grid home-featured-grid">
        {FEATURED_TOOLS.map((tool) => <ToolCard key={tool.id} tool={tool} featured />)}
      </div>
    </section>

    <section className="home-section" aria-labelledby="home-quick-heading">
      <div className="section-header"><h2 id="home-quick-heading">Quick launch</h2></div>
      <div className="home-grid home-quick-grid">
        {QUICK_LAUNCH_TOOLS.map((tool) => <a
          className="card-interactive home-quick-card"
          data-workspace-navigation
          key={tool.id}
          href={`#${tool.id}`}
          aria-labelledby={`home-quick-${tool.id}`}
        >
          <ToolIcon tool={tool} />
          <div className="home-quick-copy">
            <h3 id={`home-quick-${tool.id}`}>{tool.name}</h3>
            <p className="home-tool-description">{tool.description}</p>
          </div>
        </a>)}
      </div>
    </section>

    <section className="home-section" aria-labelledby="home-directory-heading">
      <div className="home-directory-header">
        <div className="section-header"><h2 id="home-directory-heading">All tools</h2></div>
        <div className="search-field home-filter">
          <Icon name="search" />
          <input
            ref={filterRef}
            type="search"
            aria-label={`Filter ${TOOLS.length} tools`}
            placeholder={`Filter ${TOOLS.length} tools…`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                setQuery('')
              }
            }}
          />
        </div>
      </div>
      <div className="home-filters">
        <div className="home-chip-row" role="group" aria-label="Sort tools">
          <span className="mono-label home-filter-label">Sort</span>
          <button className="chip" type="button" aria-pressed={sort === 'recommended'} onClick={() => setSort('recommended')}>Recommended</button>
          <button className="chip" type="button" aria-pressed={false} disabled aria-label="Most used, coming soon">
            Most used <span className="badge badge-soon" aria-hidden="true">Soon</span>
          </button>
          <button className="chip" type="button" aria-pressed={sort === 'name'} onClick={() => setSort('name')}>A–Z</button>
        </div>
        <div className="home-chip-row" role="group" aria-label="Filter by suite">
          <span className="mono-label home-filter-label">Suite</span>
          <button className="chip" type="button" aria-pressed={suite === 'all'} onClick={() => setSuite('all')}>All</button>
          {CATEGORIES.map((category) => <button
            className="chip"
            type="button"
            key={category}
            aria-pressed={suite === category}
            onClick={() => setSuite(category)}
          >{CATEGORY_META[category].label}</button>)}
        </div>
      </div>
      <p className="home-result-count" role="status" aria-live="polite" aria-atomic="true">Showing {visibleTools.length} of {TOOLS.length} tools</p>
      {visibleTools.length > 0
        ? <div className="home-grid home-directory-grid">
          {visibleTools.map((tool) => <ToolCard
            key={tool.id}
            tool={tool}
            favorite={favorites.includes(tool.id)}
            onToggleFavorite={onToggleFavorite}
          />)}
        </div>
        : <div className="card home-empty">
          <Icon name="search" size={28} />
          <h3>No matching tools</h3>
          <p className="home-tool-description">Try a different search or clear the suite and text filters.</p>
          <button className="button" type="button" onClick={clearFilters}>Clear filters</button>
        </div>}
    </section>
  </div>
}
