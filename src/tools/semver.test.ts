import { describe, expect, it } from 'vitest'
import { calculateSemver } from './semver'
import type { SemverOperation } from './semver'
import { DEFAULT_SETTINGS, runTool, toolExample } from './catalog'

describe('strict SemVer 2.0.0 calculator', () => {
  it('preserves component and identifier lexemes, including large integers and build leading zeros', () => {
    expect(JSON.parse(calculateSemver(' \t9007199254740993.0.42-01a.0.--+000.007\r\n', 'parse'))).toEqual({
      operation: 'parse', version: '9007199254740993.0.42-01a.0.--+000.007',
      major: '9007199254740993', minor: '0', patch: '42',
      prerelease: ['01a', '0', '--'], build: ['000', '007'],
    })
  })

  it.each([
    '0.0.0', '1.2.3', '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-0.3.7',
    '1.0.0-x.7.z.92', '1.0.0-x-y-z.--', '1.0.0--', '1.0.0+001', '1.0.0-alpha+001',
  ])('parses valid ASCII SemVer %s', (version) => {
    expect(JSON.parse(calculateSemver(version, 'parse')).version).toBe(version)
  })

  it.each([
    '', ' ', '1', '1.2', '1.2.3.4', 'v1.2.3', '=1.2.3', '^1.2.3', '~1.2.3', '1.x.3',
    '01.2.3', '1.02.3', '1.2.03', '-1.2.3', '+1.2.3', '1e2.0.0', '1.2.3-', '1.2.3+',
    '1.2.3-01', '1.2.3-alpha.00', '1.2.3-alpha..1', '1.2.3+build..1', '1.2.3+a+b',
    '1.2.3-alpha_beta', '1.2.3 alpha', '1.2.3\n1.2.4', '1.2.3-\u00e9', '\uff11.2.3',
    '\u00a01.2.3', '\uFEFF1.2.3', '1.2.3\u2028', '1.2.3\u2029', '1.2.3-\ud800',
  ])('rejects invalid grammar, numeric leading zeros, ranges, and Unicode %j', (version) => {
    expect(() => calculateSemver(version, 'parse')).toThrow()
  })

  it('follows the complete specification prerelease precedence chain in both directions', () => {
    const versions = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0']
    for (let index = 1; index < versions.length; index += 1) {
      expect(JSON.parse(calculateSemver(`${versions[index - 1]}\n${versions[index]}`, 'compare')).precedence).toBe(-1)
      expect(JSON.parse(calculateSemver(`${versions[index]}\n${versions[index - 1]}`, 'compare')).precedence).toBe(1)
    }
  })

  it.each([
    ['9007199254740992.0.0', '9007199254740993.0.0', -1],
    ['1.9007199254740993.0', '1.9007199254740992.0', 1],
    ['1.0.9007199254740992', '1.0.9007199254740993', -1],
    ['1.0.0-9007199254740992', '1.0.0-9007199254740993', -1],
    ['1.0.0-99999999999999999999', '1.0.0-a', -1],
    ['1.0.0-A', '1.0.0-a', -1],
    ['1.0.0--', '1.0.0-A', -1],
    ['1.0.0-alpha', '1.0.0-alpha.0', -1],
    ['1.0.0+build.01', '1.0.0+other.02', 0],
    ['1.0.0-alpha+build.01', '1.0.0-alpha+other.02', 0],
    ['1.0.0', '1.0.0', 0],
  ] as const)('compares %s against %s exactly, ignoring build precedence', (left, right, expected) => {
    expect(JSON.parse(calculateSemver(`${left}\r\n${right}`, 'compare'))).toMatchObject({
      precedence: expected, relation: expected === 0 ? '=' : expected < 0 ? '<' : '>', ignoresBuildMetadata: true,
    })
  })

  it.each(['\n', '\r\n', '\r'])('accepts two version lines separated by %j with ASCII edge trimming', (ending) => {
    expect(JSON.parse(calculateSemver(` \t1.2.3 \t${ending} \t1.2.4 \t${ending}`, 'compare')).precedence).toBe(-1)
  })

  it.each(['', '1.0.0', '1.0.0\n\n1.0.1', '1.0.0\n1.0.1\n1.0.2', '1.0.0 1.0.1', '1.0.0\n \n1.0.1'])('requires exactly two nonempty comparison lines: %j', (input) => {
    expect(() => calculateSemver(input, 'compare')).toThrow('exactly two nonempty version lines')
  })

  it.each([
    ['major', '2.0.0'], ['minor', '1.3.0'], ['patch', '1.2.4'],
  ] as const)('increments %s after dropping prerelease and build metadata', (operation, expected) => {
    expect(JSON.parse(calculateSemver('1.2.3-rc.1+007', operation))).toMatchObject({
      operation, input: '1.2.3-rc.1+007', version: expected, prerelease: [], build: [],
    })
  })

  it('increments exact large components rather than rounding or promoting a prerelease', () => {
    expect(JSON.parse(calculateSemver('9007199254740993.2.3', 'major')).version).toBe('9007199254740994.0.0')
    expect(JSON.parse(calculateSemver('1.9007199254740993.3', 'minor')).version).toBe('1.9007199254740994.0')
    expect(JSON.parse(calculateSemver('1.2.9007199254740993-rc.1', 'patch')).version).toBe('1.2.9007199254740994')
    expect(JSON.parse(calculateSemver('1.0.0-beta', 'major')).version).toBe('2.0.0')
  })

  it('enforces inclusive component limits on numeric and alphanumeric identifiers and increment results', () => {
    const digits = '9'.repeat(128)
    expect(JSON.parse(calculateSemver(`${digits}.0.0`, 'parse')).major).toBe(digits)
    expect(JSON.parse(calculateSemver(`1.0.0-${digits}+${'a'.repeat(128)}`, 'parse')).prerelease).toEqual([digits])
    expect(JSON.parse(calculateSemver(`${'8'.repeat(128)}.0.0`, 'major')).major).toBe('8'.repeat(127) + '9')
    for (const version of [`${digits}9.0.0`, `1.0.0-${'a'.repeat(129)}`, `1.0.0+${'a'.repeat(129)}`]) {
      expect(() => calculateSemver(version, 'parse')).toThrow('at most 128 ASCII characters')
    }
    expect(() => calculateSemver(`${digits}.0.0`, 'major')).toThrow('at most 128 ASCII characters')
    expect(JSON.parse(calculateSemver(`${digits}.0.0\n${'1' + '0'.repeat(127)}.0.0`, 'compare')).precedence).toBe(1)
  })

  it('enforces the exact 1,024-version and 4,096-input budgets without truncation', () => {
    const version = '1.2.3-' + [...Array<string>(7).fill('a'.repeat(128)), 'b'.repeat(115)].join('.')
    expect(version.length).toBe(1_024)
    expect(JSON.parse(calculateSemver(version, 'parse')).version).toBe(version)
    expect(() => calculateSemver(version + 'b', 'parse')).toThrow('at most 1,024')
    const input = ' '.repeat(4_091) + '1.2.3'
    expect(JSON.parse(calculateSemver(input, 'parse')).version).toBe('1.2.3')
    expect(() => calculateSemver(input + ' ', 'parse')).toThrow('at most 4,096')
    const compared = calculateSemver(`${version}\n${version}`, 'compare')
    expect(JSON.parse(compared).precedence).toBe(0)
    expect(compared.length).toBeLessThanOrEqual(32_768)
  })

  it.each<SemverOperation>(['parse', 'compare', 'major', 'minor', 'patch'])('runs the literal %s example through lazy dispatch with complete JSON output', async (operation) => {
    const settings = { ...DEFAULT_SETTINGS, semver: { operation } }
    const result = await runTool('semver', toolExample('semver', settings), settings)
    expect(JSON.parse(result.text).operation).toBe(operation)
    expect(result.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    await expect(runTool('semver', '^1.0.0', settings)).rejects.toThrow()
  })
})
