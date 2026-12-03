import { describe, expect, it } from 'vitest'
import { inspectJsonTree } from './json-tree'

describe('bounded JSON tree inspection', () => {
  it('retains ordered decoded keys and raw primitive tokens for inert rendering', () => {
    const inspection = inspectJsonTree('{"10":9007199254740993,"2":1e400,"__proto__":{"constructor":"\\u0061\\/"},"a":[-0,{},[]]}')
    expect(inspection.nodes).toBe(9)
    expect(inspection.containerDepth).toBe(3)
    expect(inspection.root).toMatchObject({
      kind: 'object',
      entries: [
        { key: '10', keyJson: '"10"', value: { kind: 'number', raw: '9007199254740993' } },
        { key: '2', keyJson: '"2"', value: { kind: 'number', raw: '1e400' } },
        { key: '__proto__', value: { kind: 'object', entries: [{ key: 'constructor', value: { raw: '"\\u0061\\/"' } }] } },
        { key: 'a', value: { kind: 'array', items: [{ raw: '-0' }, { kind: 'object', entries: [] }, { kind: 'array', items: [] }] } },
      ],
    })
  })

  it.each(['null', 'true', 'false', '-0', '1e400', '"\\ud800"'])('supports a scalar %s root with zero container levels', (input) => {
    expect(inspectJsonTree(input)).toMatchObject({ root: { raw: input }, nodes: 1, containerDepth: 0 })
  })

  it('enforces the inclusive 100,000-unit input, 20-container, and 2,000-value-node bounds', () => {
    const input = ' '.repeat(99_996) + 'null'
    expect(inspectJsonTree(input).nodes).toBe(1)
    expect(() => inspectJsonTree(input + ' ')).toThrow('100,000')
    const nested = '['.repeat(20) + ']'.repeat(20)
    expect(inspectJsonTree(nested)).toMatchObject({ nodes: 20, containerDepth: 20 })
    expect(() => inspectJsonTree('[' + nested + ']')).toThrow('20 nested containers')
    const nodes = '[' + '0,'.repeat(1_998) + '0]'
    expect(inspectJsonTree(nodes)).toMatchObject({ nodes: 2_000, containerDepth: 1 })
    expect(() => inspectJsonTree(nodes.slice(0, -1) + ',0]')).toThrow('2,000 value nodes')
  })

  it('rejects duplicate decoded keys, invalid JSON, and literal unpaired surrogates', () => {
    expect(() => inspectJsonTree('{"a":0,"\\u0061":1}')).toThrow('duplicate decoded')
    expect(() => inspectJsonTree('[1,]')).toThrow('Invalid JSON')
    expect(() => inspectJsonTree('"\ud800"')).toThrow('surrogate')
  })
})
