import { describe, expect, it } from 'vitest'
import { sortJsonKeys } from './json-sort'

describe('JSON key sorter', () => {
  it('sorts decoded keys recursively by UTF-16 code units while preserving key/value tokens and array order', () => {
    const input = '{"z":[{"b":1e400,"a":9007199254740993},-0,1.2300e+4],"2":true,"10":null,"\\u0061":"\\u0062\\/","A":{},"\ud83d\ude00":0,"\ue000":1}'
    const expected = '{\n  "10": null,\n  "2": true,\n  "A": {},\n  "\\u0061": "\\u0062\\/",\n  "z": [\n    {\n      "a": 9007199254740993,\n      "b": 1e400\n    },\n    -0,\n    1.2300e+4\n  ],\n  "\ud83d\ude00": 0,\n  "\ue000": 1\n}'
    expect(sortJsonKeys(input)).toBe(expected)
    expect(sortJsonKeys(expected)).toBe(expected)
  })

  it.each(['null', 'true', 'false', '-0', '1e400', '"\\u0061"', '[]', '{}'])('accepts a %s root', (input) => {
    expect(sortJsonKeys(input)).toBe(input)
  })

  it('accepts exactly 500,000 complete output code units and rejects the next unit without truncating', () => {
    const prefix = '['.repeat(40) + '0,'.repeat(5_000) + '"'
    const suffix = '"' + ']'.repeat(40)
    const overhead = JSON.stringify(JSON.parse(prefix + suffix), null, 2).length
    const input = prefix + 'x'.repeat(500_000 - overhead) + suffix
    expect(input.length).toBeLessThan(100_000)
    const result = sortJsonKeys(input)
    expect(result.length).toBe(500_000)
    expect(JSON.parse(result)).toEqual(JSON.parse(input))
    expect(() => sortJsonKeys(prefix + 'x'.repeat(500_001 - overhead) + suffix)).toThrow('500,000')
  })
})
