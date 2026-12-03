import { assertWellFormed } from './text'

export type XmlMode = 'format' | 'validate'
export type XmlIndent = '2' | '4' | 'tab'

export const XML_INPUT_LIMIT = 100_000
export const XML_OUTPUT_LIMIT = 500_000
export const XML_DEPTH_LIMIT = 64
export const XML_NODE_LIMIT = 10_000

interface XmlSpan {
  kind: 'text' | 'comment' | 'cdata' | 'pi'
  start: number
  end: number
}

interface XmlElement {
  kind: 'element'
  name: string
  start: number
  openEnd: number
  closeStart: number
  end: number
  depth: number
  parent: XmlElement | undefined
  children: (XmlSpan | XmlElement)[]
  frozen: boolean
}

interface Edit {
  start: number
  end: number
  text: string
}

function isXmlWhitespace(text: string): boolean {
  return /^[\t\r\n ]*$/.test(text)
}

function readOpeningTag(input: string, start: number) {
  let cursor = start + 1
  while (cursor < input.length && !/[\t\r\n />]/.test(input.charAt(cursor))) cursor += 1
  const name = input.slice(start + 1, cursor)
  if (!name) throw new Error('Invalid XML: an opening tag needs an element name.')
  let attributes = 0
  while (cursor < input.length) {
    while (cursor < input.length && isXmlWhitespace(input.charAt(cursor))) cursor += 1
    if (input.charAt(cursor) === '>') return { name, end: cursor + 1, selfClosing: false, attributes }
    if (input.startsWith('/>', cursor)) return { name, end: cursor + 2, selfClosing: true, attributes }
    const attributeStart = cursor
    while (cursor < input.length && !/[\t\r\n =/>]/.test(input.charAt(cursor))) cursor += 1
    if (cursor === attributeStart) throw new Error('Invalid XML: check the attribute name or tag ending.')
    while (cursor < input.length && isXmlWhitespace(input.charAt(cursor))) cursor += 1
    if (input.charAt(cursor) !== '=') throw new Error('Invalid XML: each attribute needs an equals sign and a quoted value.')
    cursor += 1
    while (cursor < input.length && isXmlWhitespace(input.charAt(cursor))) cursor += 1
    const quote = input.charAt(cursor)
    if (quote !== '"' && quote !== "'") throw new Error('Invalid XML: attribute values need single or double quotes.')
    const end = input.indexOf(quote, cursor + 1)
    if (end === -1) throw new Error('Invalid XML: an attribute value has no closing quote.')
    cursor = end + 1
    attributes += 1
    if (cursor < input.length && !/[\t\r\n />]/.test(input.charAt(cursor))) {
      throw new Error('Invalid XML: separate attributes with XML whitespace.')
    }
  }
  throw new Error('Invalid XML: an opening tag has no closing ">".')
}

function scanXml(input: string) {
  const roots: (XmlSpan | XmlElement)[] = []
  const elements: XmlElement[] = []
  const stack: XmlElement[] = []
  let cursor = 0
  let nodeCount = 0
  let maxDepth = 0

  function countNodes(count: number) {
    nodeCount += count
    if (nodeCount > XML_NODE_LIMIT) {
      throw new Error('XML accepts at most 10,000 input lexical nodes including attributes, text, comments, CDATA, and processing instructions. Use a smaller document.')
    }
  }

  while (cursor < input.length) {
    const parent = stack.at(-1)
    const children = parent?.children ?? roots
    let kind: XmlSpan['kind'] | undefined
    let end = cursor
    if (input.charAt(cursor) !== '<') {
      kind = 'text'
      end = input.indexOf('<', cursor)
      if (end === -1) end = input.length
    } else if (input.startsWith('<!--', cursor)) {
      kind = 'comment'
      const closing = input.indexOf('-->', cursor + 4)
      if (closing === -1) throw new Error('Invalid XML: a comment has no closing "-->".')
      end = closing + 3
    } else if (input.startsWith('<![CDATA[', cursor)) {
      kind = 'cdata'
      const closing = input.indexOf(']]>', cursor + 9)
      if (closing === -1) throw new Error('Invalid XML: a CDATA section has no closing "]]>".')
      end = closing + 3
    } else if (input.startsWith('<?', cursor)) {
      kind = 'pi'
      const closing = input.indexOf('?>', cursor + 2)
      if (closing === -1) throw new Error('Invalid XML: a processing instruction has no closing "?>".')
      end = closing + 2
    } else if (input.startsWith('<!', cursor)) {
      throw new Error('DOCTYPE, entity declarations, and other DTD markup are unsupported. Remove the declaration; external resources and custom entities are not processed.')
    } else if (input.startsWith('</', cursor)) {
      end = input.indexOf('>', cursor + 2)
      if (end === -1) throw new Error('Invalid XML: a closing tag has no closing ">".')
      const name = input.slice(cursor + 2, end).replace(/[\t\r\n ]+$/, '')
      const element = stack.pop()
      if (!element || element.name !== name) throw new Error('Invalid XML: mismatched closing tag.')
      element.closeStart = cursor
      element.end = end + 1
      cursor = end + 1
      continue
    } else {
      const depth = stack.length + 1
      if (depth > XML_DEPTH_LIMIT) throw new Error('XML accepts at most 64 element nesting levels. Use a shallower document.')
      const tag = readOpeningTag(input, cursor)
      countNodes(1 + tag.attributes)
      const element: XmlElement = {
        kind: 'element', name: tag.name, start: cursor, openEnd: tag.end,
        closeStart: tag.end, end: tag.end, depth, parent, children: [], frozen: false,
      }
      children.push(element)
      elements.push(element)
      maxDepth = Math.max(maxDepth, depth)
      if (!tag.selfClosing) stack.push(element)
      cursor = tag.end
      continue
    }
    countNodes(1)
    children.push({ kind, start: cursor, end })
    cursor = end
  }
  if (stack.length) throw new Error('Invalid XML: an element has no matching closing tag.')
  if (roots.filter((node) => node.kind === 'element').length !== 1) {
    throw new Error('Invalid XML: enter exactly one root element.')
  }
  for (const node of roots) {
    if (node.kind !== 'pi') continue
    const raw = input.slice(node.start, node.end)
    if (!/^<\?xml(?:[\t\r\n ]|\?>)/.test(raw)) continue
    const version = /^<\?xml[\t\r\n ]+version[\t\r\n ]*=[\t\r\n ]*(["'])(.*?)\1/.exec(raw)?.[2]
    if (version !== '1.0') throw new Error('This XML workspace supports XML 1.0 only. Use a version="1.0" declaration or omit it.')
    const encoding = /[\t\r\n ]encoding[\t\r\n ]*=[\t\r\n ]*(["'])(.*?)\1/.exec(raw)?.[2]
    if (encoding !== undefined && encoding.toLowerCase() !== 'utf-8') {
      throw new Error('Only absent or UTF-8 XML declaration encodings are supported. Copy/download uses UTF-8; other declared encodings would mislabel the exported bytes.')
    }
  }
  return { elements, nodeCount, maxDepth }
}

function parseXml(input: string, elements: XmlElement[]): void {
  if (typeof DOMParser === 'undefined') throw new Error('XML validation needs DOMParser in a current browser.')
  const marker = 'jellybox-xml-validation'
  // A trailing comment distinguishes success from parser diagnostics without reserving user element names.
  const document = new DOMParser().parseFromString(`${input}<!--${marker}-->`, 'application/xml')
  if (document.lastChild?.nodeType !== 8 || document.lastChild.nodeValue !== marker || !document.documentElement || document.doctype) {
    const diagnostic = document.documentElement?.textContent ?? ''
    const location = /(?:line\s+(\d+)(?:\s+at)?\s+column\s+(\d+)|(\d+):(\d+):)/i.exec(diagnostic)
    const line = location?.[1] ?? location?.[3]
    const column = location?.[2] ?? location?.[4]
    throw new Error(`Invalid XML${line && column ? ` at line ${line}, column ${column}` : ''}. Check names, namespaces, attributes, character references, and document structure.`)
  }
  const parsedElements = document.getElementsByTagName('*')
  if (parsedElements.length !== elements.length) throw new Error('Invalid XML: the parsed element structure does not match the source.')
  for (const [index, element] of elements.entries()) {
    const parsed = parsedElements.item(index)
    if (!parsed || parsed.tagName !== element.name) throw new Error('Invalid XML: the parsed element structure does not match the source.')
    const space = parsed.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'space')
    element.frozen = Boolean(element.parent?.frozen) || (space !== null && space !== 'default') || element.children.some((child) =>
      child.kind === 'cdata' || (child.kind === 'text' && !isXmlWhitespace(input.slice(child.start, child.end))))
  }
}

function formatXml(input: string, elements: XmlElement[], indent: XmlIndent): string {
  const unit = indent === 'tab' ? '\t' : ' '.repeat(Number(indent))
  const edits: Edit[] = []
  let outputLength = input.length
  function gap(start: number, end: number, depth: number) {
    const text = '\n' + unit.repeat(depth)
    if (input.slice(start, end) !== text) {
      edits.push({ start, end, text })
      outputLength += text.length - (end - start)
    }
  }
  for (const element of elements) {
    if (element.frozen || !element.children.some((child) => child.kind === 'element')) continue
    let cursor = element.openEnd
    for (const child of element.children) {
      if (child.kind === 'text') continue
      gap(cursor, child.start, element.depth)
      cursor = child.end
    }
    gap(cursor, element.closeStart, element.depth - 1)
  }
  if (outputLength > XML_OUTPUT_LIMIT) {
    throw new Error('Formatted XML would exceed 500,000 UTF-16 code units. Use a smaller document or less indentation; no partial result is returned.')
  }
  const parts: string[] = []
  let cursor = 0
  for (const edit of edits.sort((a, b) => a.start - b.start)) {
    if (edit.start < cursor) throw new Error('XML formatting spans overlap. The original document was not changed.')
    parts.push(input.slice(cursor, edit.start), edit.text)
    cursor = edit.end
  }
  parts.push(input.slice(cursor))
  return parts.join('')
}

export function transformXml(input: string, mode: XmlMode, indent: XmlIndent = '2') {
  if (mode !== 'format' && mode !== 'validate') throw new Error('Choose XML format or validate only.')
  if (mode === 'format' && !['2', '4', 'tab'].includes(indent)) throw new Error('Choose XML indentation of 2 spaces, 4 spaces, or tabs.')
  if (input.length > XML_INPUT_LIMIT) throw new Error('XML accepts at most 100,000 input UTF-16 code units. Use a smaller document.')
  assertWellFormed(input)
  const { elements, nodeCount, maxDepth } = scanXml(input)
  parseXml(input, elements)
  const text = mode === 'validate' ? input : formatXml(input, elements, indent)
  return { text, changed: text !== input, nodeCount, maxDepth }
}
