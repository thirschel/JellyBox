import { describe, expect, it } from 'vitest'
import { checkContrast, textContrastChecks } from './contrast-checker'
import { DEFAULT_SETTINGS, runTool, toolExample } from './catalog'

describe('opaque sRGB text contrast', () => {
  it.each([
    ['#000000', '#FFFFFF', 21],
    ['#FF0000', '#FFFFFF', 3.9984767707539985],
    ['#00FF00', '#FFFFFF', 1.3721902770517513],
    ['#0000FF', '#FFFFFF', 8.592471358428805],
  ] as const)('matches reference luminance/ratios for %s on %s', (foreground, background, ratio) => {
    const report = checkContrast(foreground, background)
    expect(report.ratio).toBeCloseTo(ratio, 13)
    expect(report.ratio).toBeGreaterThanOrEqual(1)
    expect(report.ratio).toBeLessThanOrEqual(21)
    expect(report.background.relativeLuminance).toBe(1)
  })

  it('linearizes channels on both sides of the WCAG 2.2 sRGB breakpoint', () => {
    expect(checkContrast('#0A0A0A', '#FFF').foreground.relativeLuminance).toBeCloseTo(0.003035269835488375, 15)
    expect(checkContrast('#0B0B0B', '#FFF').foreground.relativeLuminance).toBeCloseTo(0.003346535763899161, 15)
    expect(checkContrast('#F00', '#FFF').foreground.relativeLuminance).toBe(0.2126)
    expect(checkContrast('#0F0', '#FFF').foreground.relativeLuminance).toBe(0.7152)
    expect(checkContrast('#00F', '#FFF').foreground.relativeLuminance).toBe(0.0722)
  })

  it('expands either hex case, trims only surrounding ASCII whitespace, and preserves identical/reversed results', () => {
    const report = checkContrast(' \t#aB3\r\n', '\v\f#Ab3 ')
    expect(report.foreground.hex).toBe('#AABB33')
    expect(report.background).toEqual(report.foreground)
    expect(report.ratio).toBe(1)
    expect(report.displayRatio).toBe('1.00:1')
    expect(report.checks.every((check) => !check.passes)).toBe(true)
    const forward = checkContrast('#123456', '#FEDCBA')
    const reverse = checkContrast('#FEDCBA', '#123456')
    expect(reverse.foreground).toEqual(forward.background)
    expect(reverse.background).toEqual(forward.foreground)
    expect(reverse.ratio).toBe(forward.ratio)
    expect(reverse.checks).toEqual(forward.checks)
  })

  it.each([
    [3, [false, false, true, false], [false, false, false, false]],
    [4.5, [true, false, true, true], [false, false, true, false]],
    [7, [true, true, true, true], [true, false, true, true]],
  ] as const)('passes exact %s boundaries without a tolerance or pre-rounding', (ratio, at, below) => {
    expect(textContrastChecks(ratio).map((check) => check.passes)).toEqual(at)
    expect(textContrastChecks(ratio - Number.EPSILON * ratio).map((check) => check.passes)).toEqual(below)
    expect(textContrastChecks(ratio + Number.EPSILON * ratio).map((check) => check.passes)).toEqual(at)
  })

  it.each([
    ['#0099FF', 3, 'Large', 'AA', 2.99978868018584],
    ['#006FFB', 4.5, 'Normal', 'AA', 4.499888087779618],
    ['#003CF8', 7, 'Normal', 'AAA', 6.995789329018831],
  ] as const)('fails %s at the raw threshold even when the display rounds to %s', (hex, threshold, textSize, level, ratio) => {
    const report = checkContrast(hex, '#FFF')
    expect(report.ratio).toBeCloseTo(ratio, 13)
    expect(report.ratio).toBeLessThan(threshold)
    expect(report.displayRatio).toBe(`${threshold.toFixed(2)}:1`)
    expect(report.checks.find((check) => check.textSize === textSize && check.level === level))
      .toEqual({ textSize, level, minimumRatio: threshold, passes: false })
  })

  it.each([
    '', ' ', 'FFF', '0xFFFFFF', '#12', '#1234', '#12345', '#12345678', '#1234567', '#GGG',
    'white', 'transparent', 'rgb(0,0,0)', 'hsl(0 0% 0%)', '#12 3456', '#000; color:red',
    '#000\n#FFF', '\u00a0#FFF', '#FFF\uFEFF', '\uFF03FFF', '#\uFF26FF', '\ud800',
    '<svg onload="alert(1)">',
  ])('rejects invalid, alpha, CSS, or ambiguous color input %j in either field', (input) => {
    expect(() => checkContrast(input, '#FFF')).toThrow('Foreground: enter an opaque sRGB hex color')
    expect(() => checkContrast('#000', input)).toThrow('Background: enter an opaque sRGB hex color')
  })

  it('enforces the inclusive raw per-color limit before trimming without truncation', () => {
    const padded = ' '.repeat(60) + '#FFF'
    expect(checkContrast(padded, padded).ratio).toBe(1)
    expect(() => checkContrast(padded + ' ', '#000')).toThrow('Foreground accepts at most 64')
    expect(() => checkContrast('#000', padded + ' ')).toThrow('Background accepts at most 64')
  })

  it.each([NaN, Infinity, -Infinity, 0, 0.99999, 21.00001])('rejects an invalid classifier ratio %s', (ratio) => {
    expect(() => textContrastChecks(ratio)).toThrow('finite ratio from 1 to 21')
  })

  it('dispatches the example lazily with the complete typed JSON export, raw ratio, and scope warning', async () => {
    const settings = { ...DEFAULT_SETTINGS, 'contrast-checker': { background: '#FFFFFF' } }
    const result = await runTool('contrast-checker', toolExample('contrast-checker', settings), settings)
    expect(result.contrast?.ratio).toBe(21)
    expect(JSON.parse(result.text)).toEqual(result.contrast)
    expect(result.contrast?.checks).toEqual([
      { textSize: 'Normal', level: 'AA', minimumRatio: 4.5, passes: true },
      { textSize: 'Normal', level: 'AAA', minimumRatio: 7, passes: true },
      { textSize: 'Large', level: 'AA', minimumRatio: 3, passes: true },
      { textSize: 'Large', level: 'AAA', minimumRatio: 4.5, passes: true },
    ])
    expect(result.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    expect(result.message).toContain('unrounded ratio')
    expect(result.message).toContain('not page accessibility')
    await expect(runTool('contrast-checker', '#000', DEFAULT_SETTINGS)).rejects.toThrow('Background')
  })
})
