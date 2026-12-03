export type SemverOperation = 'parse' | 'compare' | 'major' | 'minor' | 'patch'

interface Version {
  version: string
  major: string
  minor: string
  patch: string
  prerelease: string[]
  build: string[]
}

function trimAscii(value: string): string {
  return value.replace(/^[\x09-\x0d\x20]+|[\x09-\x0d\x20]+$/g, '')
}

function parseVersion(input: string): Version {
  const version = trimAscii(input)
  if (version.length > 1_024) {
    throw new Error('Each SemVer version accepts at most 1,024 UTF-16 code units, excluding surrounding ASCII whitespace.')
  }
  const match = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(version)
  if (!match?.[1] || !match[2] || !match[3]) {
    throw new Error('Enter a strict SemVer 2.0.0 version: major.minor.patch with optional -prerelease and +build identifiers. No v prefix, ranges, or leading-zero core numbers.')
  }
  const parsed = {
    version,
    major: match[1],
    minor: match[2],
    patch: match[3],
    prerelease: match[4]?.split('.') ?? [],
    build: match[5]?.split('.') ?? [],
  }
  if ([parsed.major, parsed.minor, parsed.patch, ...parsed.prerelease, ...parsed.build].some((part) => part.length > 128)) {
    throw new Error('Each SemVer core component and prerelease/build identifier accepts at most 128 ASCII characters, including an incremented component.')
  }
  if (parsed.prerelease.some((part) => /^0[0-9]+$/.test(part))) {
    throw new Error('Numeric prerelease identifiers must not contain leading zeros. Build identifiers may contain leading zeros.')
  }
  return parsed
}

function compareNumeric(left: string, right: string): -1 | 0 | 1 {
  if (left.length !== right.length) return left.length < right.length ? -1 : 1
  return left === right ? 0 : left < right ? -1 : 1
}

function compareVersions(left: Version, right: Version): -1 | 0 | 1 {
  for (const component of ['major', 'minor', 'patch'] as const) {
    const order = compareNumeric(left[component], right[component])
    if (order) return order
  }
  if (!left.prerelease.length || !right.prerelease.length) {
    return left.prerelease.length === right.prerelease.length ? 0 : left.prerelease.length ? -1 : 1
  }
  for (let index = 0; index < Math.max(left.prerelease.length, right.prerelease.length); index += 1) {
    const a = left.prerelease[index]
    const b = right.prerelease[index]
    if (a === undefined) return -1
    if (b === undefined) return 1
    if (a === b) continue
    const aNumeric = /^[0-9]+$/.test(a)
    const bNumeric = /^[0-9]+$/.test(b)
    if (aNumeric && bNumeric) return compareNumeric(a, b)
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1
    return a < b ? -1 : 1
  }
  return 0
}

export function calculateSemver(input: string, operation: SemverOperation): string {
  if (input.length > 4_096) {
    throw new Error('SemVer accepts at most 4,096 input UTF-16 code units, including line endings and surrounding whitespace.')
  }
  let result: object
  switch (operation) {
    case 'parse':
      result = { operation, ...parseVersion(input) }
      break
    case 'compare': {
      const lines = trimAscii(input).split(/\r\n|\r|\n/)
      const [first, second] = lines
      if (lines.length !== 2 || first === undefined || second === undefined || !trimAscii(first) || !trimAscii(second)) {
        throw new Error('Compare needs exactly two nonempty version lines, separated by LF, CRLF, or CR.')
      }
      const left = parseVersion(first)
      const right = parseVersion(second)
      const precedence = compareVersions(left, right)
      result = { operation, left, right, precedence, relation: precedence === 0 ? '=' : precedence < 0 ? '<' : '>', ignoresBuildMetadata: true }
      break
    }
    case 'major':
    case 'minor':
    case 'patch': {
      const original = parseVersion(input)
      const major = operation === 'major' ? (BigInt(original.major) + 1n).toString() : original.major
      const minor = operation === 'major' ? '0' : operation === 'minor' ? (BigInt(original.minor) + 1n).toString() : original.minor
      const patch = operation === 'patch' ? (BigInt(original.patch) + 1n).toString() : '0'
      result = { operation, input: original.version, ...parseVersion(`${major}.${minor}.${patch}`) }
      break
    }
    default:
      throw new Error('Choose SemVer parse, compare, or increment major, minor, or patch.')
  }
  const text = JSON.stringify(result, null, 2)
  if (text.length > 32_768) {
    throw new Error('The complete SemVer result exceeds 32,768 output UTF-16 code units. Nothing was truncated.')
  }
  return text
}
