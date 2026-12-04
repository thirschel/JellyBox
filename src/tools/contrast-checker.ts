export interface ContrastColor {
  hex: string
  relativeLuminance: number
}

export interface TextContrastCheck {
  textSize: 'Normal' | 'Large'
  level: 'AA' | 'AAA'
  minimumRatio: number
  passes: boolean
}

export interface ContrastReport {
  foreground: ContrastColor
  background: ContrastColor
  ratio: number
  displayRatio: string
  checks: TextContrastCheck[]
}

function linearChannel(hex: string): number {
  const channel = Number.parseInt(hex, 16) / 255
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

function parseOpaqueHex(input: string, label: string): ContrastColor {
  if (input.length > 64) {
    throw new Error(`${label} accepts at most 64 input UTF-16 code units, including surrounding ASCII whitespace.`)
  }
  const value = input.replace(/^[\x09-\x0d\x20]+|[\x09-\x0d\x20]+$/g, '')
  if (!/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value)) {
    throw new Error(`${label}: enter an opaque sRGB hex color as #RGB or #RRGGBB. Alpha, color names, and other CSS syntax are not supported.`)
  }
  const hex = (value.length === 4 ? `#${value.slice(1).replace(/./g, '$&$&')}` : value).toUpperCase()
  return {
    hex,
    relativeLuminance: 0.2126 * linearChannel(hex.slice(1, 3))
      + 0.7152 * linearChannel(hex.slice(3, 5))
      + 0.0722 * linearChannel(hex.slice(5, 7)),
  }
}

export function textContrastChecks(ratio: number): TextContrastCheck[] {
  if (!Number.isFinite(ratio) || ratio < 1 || ratio > 21) {
    throw new Error('Text contrast needs a finite ratio from 1 to 21.')
  }
  return [
    { textSize: 'Normal', level: 'AA', minimumRatio: 4.5, passes: ratio >= 4.5 },
    { textSize: 'Normal', level: 'AAA', minimumRatio: 7, passes: ratio >= 7 },
    { textSize: 'Large', level: 'AA', minimumRatio: 3, passes: ratio >= 3 },
    { textSize: 'Large', level: 'AAA', minimumRatio: 4.5, passes: ratio >= 4.5 },
  ]
}

export function checkContrast(foregroundInput: string, backgroundInput: string): ContrastReport {
  const foreground = parseOpaqueHex(foregroundInput, 'Foreground')
  const background = parseOpaqueHex(backgroundInput, 'Background')
  const lighter = Math.max(foreground.relativeLuminance, background.relativeLuminance)
  const darker = Math.min(foreground.relativeLuminance, background.relativeLuminance)
  const ratio = (lighter + 0.05) / (darker + 0.05)
  return { foreground, background, ratio, displayRatio: `${ratio.toFixed(2)}:1`, checks: textContrastChecks(ratio) }
}
