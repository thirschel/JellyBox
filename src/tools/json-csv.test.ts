import { describe, expect, it } from 'vitest'
import { parseCsv } from '../csv/core'
import { convertJsonToCsv } from './json-csv'
import { TABULAR_OUTPUT_LIMIT } from './flat-json-table'

describe('pasted JSON to complete CSV', () => {
  it('quotes RFC4180 fields, uses CRLF records and preserves Unicode, BOMs, empty text and source order', async () => {
    const input = '[{"2":"\ufeff\u96ea \ud83c\udf4a","1":"a,\\"b\\"\\r\\nc","empty":"","nil":null,"flag":false,"n":-0},{"1":"next","flag":true},{}]'
    const result = await convertJsonToCsv(input, false)
    expect(result).toEqual({
      text: '"2","1","empty","nil","flag","n"\r\n"\ufeff\u96ea \u{1f34a}","a,""b""\r\nc","","","false","-0"\r\n"","next","","","true",""\r\n"","","","","",""\r\n',
      rowCount: 3, columnCount: 6,
    })
    expect(parseCsv(new TextEncoder().encode(result.text), ',')).toEqual({
      headers: ['2', '1', 'empty', 'nil', 'flag', 'n'],
      rows: [
        ['\ufeff\u96ea \u{1f34a}', 'a,"b"\r\nc', '', '', 'false', '-0'],
        ['', 'next', '', '', 'true', ''], ['', '', '', '', '', ''],
      ],
    })
  })

  it('does not guess/stringify values or reorder prototype names and repeated rows', async () => {
    const input = '[{"__proto__":"001","constructor":"900719925474099312345","toString":"null","":""},{"__proto__":"001","constructor":"900719925474099312345","toString":"null","":""}]'
    expect((await convertJsonToCsv(input, false)).text).toBe(
      '"__proto__","constructor","toString",""\r\n"001","900719925474099312345","null",""\r\n"001","900719925474099312345","null",""\r\n',
    )
    expect((await convertJsonToCsv('[{"x":9007199254740991,"y":-9007199254740991}]', false)).text).toBe(
      '"x","y"\r\n"9007199254740991","-9007199254740991"\r\n',
    )
  })

  it('shares the CSV formula-prefix policy for headers and cells, with an explicit raw opt-out', async () => {
    const input = JSON.stringify([{
      '=header': '=1+1', '+plus': '+1', '-minus': -2, '@at': '@x', '\ttab': '\tx', '\rcr': '\rx',
      ' plain': ' =1+1', apostrophe: "'=1+1",
    }])
    const raw = await convertJsonToCsv(input, false)
    const protectedCsv = await convertJsonToCsv(input, true)
    const parsedRaw = parseCsv(new TextEncoder().encode(raw.text), ',')
    const parsedProtected = parseCsv(new TextEncoder().encode(protectedCsv.text), ',')
    const prefix = (value: string) => /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
    expect(parsedProtected.headers).toEqual(parsedRaw.headers.map(prefix))
    expect(parsedProtected.rows[0]).toEqual(parsedRaw.rows[0]?.map(prefix))
    expect(parsedProtected.rows[0]?.[2]).toBe("'-2")
    expect(parsedProtected.rows[0]?.[6]).toBe(' =1+1')
    expect(parsedProtected.rows[0]?.[7]).toBe("'=1+1")
    await expect(convertJsonToCsv('[{"=x":1,"\'=x":2}]', true)).rejects.toThrow('create duplicate headers')
    expect((await convertJsonToCsv('[{"=x":1,"\'=x":2}]', false)).columnCount).toBe(2)
  })

  it.each(['[]', '[{}]', '[{},{}]'])('rejects %s because columns cannot be inferred', async (input) => {
    await expect(convertJsonToCsv(input, true)).rejects.toThrow('no columns to export')
  })

  it('accepts the exact complete-output ceiling and rejects the next unit rather than returning a preview', async () => {
    const header = Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`k${index}`, '']))
    const rows: Record<string, string>[] = [header, ...Array.from({ length: 199 }, () => ({}))]
    const base = (await convertJsonToCsv(JSON.stringify(rows), false)).text.length
    let remaining = TABULAR_OUTPUT_LIMIT - base
    for (let index = 0; remaining > 0; index += 1) {
      const length = Math.min(16_384, remaining)
      rows[index]!.k0 = 'x'.repeat(length)
      remaining -= length
    }
    const input = JSON.stringify(rows)
    expect(input.length).toBeLessThan(100_000)
    const result = await convertJsonToCsv(input, false)
    expect(result.text.length).toBe(TABULAR_OUTPUT_LIMIT)
    expect(result.text.endsWith('\r\n')).toBe(true)
    rows[4] = { k0: 'x' }
    await expect(convertJsonToCsv(JSON.stringify(rows), false)).rejects.toThrow('complete CSV exceeds 100,000')
  })
})
