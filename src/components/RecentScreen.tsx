import { useEffect, useState } from 'react'
import type { Ref } from 'react'
import { formatLastUsed } from '../recent-tools'
import type { RecentTool } from '../recent-tools'
import { CATEGORY_META, TOOL_ICONS, TOOLS } from '../tools/catalog'
import { Icon } from './Icon'

export function RecentScreen({ recentTools, headingRef }: {
  recentTools: readonly RecentTool[]
  headingRef: Ref<HTMLHeadingElement>
}) {
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    const update = () => setNow(Date.now())
    const timer = window.setInterval(update, 60_000)
    window.addEventListener('focus', update)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', update)
    }
  }, [])

  return <div className="recent">
    <header className="recent-heading">
      <h1 ref={headingRef} tabIndex={-1}>Recent tools</h1>
      <p>Tools you have opened, most recent first. Select one to open a fresh workspace.</p>
    </header>

    {recentTools.length > 0 ? <ol className="recent-list" aria-label="Recently used tools">
      {recentTools.map(({ id, lastUsed }) => {
        const tool = TOOLS.find((item) => item.id === id)!
        return <li key={id}>
          <a className="recent-tool" data-workspace-navigation href={`#${id}`} aria-label={`Open ${tool.name}`} aria-describedby={`recent-used-${id}`}>
            <span className="recent-tool-icon" data-tone={CATEGORY_META[tool.category].tone}><Icon name={TOOL_ICONS[id]} size={24} /></span>
            <span className="recent-tool-copy"><strong>{tool.name}</strong><span>{CATEGORY_META[tool.category].label}</span></span>
            <span className="recent-tool-used" id={`recent-used-${id}`}>
              <span>Last used</span>
              <time dateTime={new Date(lastUsed).toISOString()} title={new Date(lastUsed).toLocaleString()}>{formatLastUsed(lastUsed, now)}</time>
            </span>
            <Icon name="arrow_forward" size={18} />
          </a>
        </li>
      })}
    </ol> : <section className="recent-empty" aria-labelledby="recent-empty-heading">
      <Icon name="history" size={28} />
      <h2 id="recent-empty-heading">No recent tools yet</h2>
      <p>Open a tool to find it here next time.</p>
      <a className="button primary" data-workspace-navigation href="#home">Browse tools<Icon name="arrow_forward" size={16} /></a>
    </section>}

    <p className="recent-privacy"><Icon name="shield" size={16} />History stays in this browser and contains only tool IDs and last-opened times. Clear it with Reset Jellybox data in <a data-workspace-navigation href="#settings">Settings</a>.</p>
  </div>
}
