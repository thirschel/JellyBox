import type { JsonNode } from '../tools/json-ast'

function TreeNode({ node, label, root = false }: { node: JsonNode; label: string; root?: boolean }) {
  if (node.kind !== 'object' && node.kind !== 'array') {
    return <li className="json-tree-row"><code><bdi className="json-tree-key">{label}</bdi><span className="json-tree-punctuation">: </span><bdi className={`json-tree-value json-tree-value-${node.kind}`}>{node.raw}</bdi></code></li>
  }
  const count = node.kind === 'object' ? node.entries.length : node.items.length
  const unit = node.kind === 'object' ? count === 1 ? 'property' : 'properties' : count === 1 ? 'item' : 'items'
  return <li>
    <details open={root}>
      <summary><code><bdi className="json-tree-key">{label}</bdi></code> <span className="json-tree-kind">{node.kind} ({count} {unit})</span></summary>
      {count ? <ul>
        {node.kind === 'object'
          ? node.entries.map((entry) => <TreeNode key={entry.key} node={entry.value} label={entry.keyJson} />)
          : node.items.map((item, index) => <TreeNode key={index} node={item} label={`[${index}]`} />)}
      </ul> : <p className="json-tree-empty">Empty {node.kind}.</p>}
    </details>
  </li>
}

export default function JsonTreePreview({ node, source }: { node: JsonNode; source: string }) {
  return <>
    <div className="json-tree-preview" id="tool-output" role="region" aria-label="JSON tree" tabIndex={0}>
      <ul className="json-tree"><TreeNode node={node} label="Root" root /></ul>
    </div>
    <details className="json-tree-source">
      <summary>Original JSON</summary>
      <textarea className="code-editor output-editor" value={source} readOnly spellCheck={false} autoComplete="off" aria-label="Original JSON" />
    </details>
  </>
}
