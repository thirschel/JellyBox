import { describe, expect, it } from 'vitest'
import { calculateIpv4Cidr } from './ipv4-cidr'
import { DEFAULT_SETTINGS, runTool, toolExample } from './catalog'

describe('strict offline IPv4/CIDR calculator', () => {
  it('normalizes host bits and reports the complete conventional subnet contract', () => {
    expect(JSON.parse(calculateIpv4Cidr(' \t203.0.113.129/24\r\n'))).toEqual({
      address: '203.0.113.129', prefixLength: 24, normalizedCidr: '203.0.113.0/24', hostBitsSet: true,
      network: '203.0.113.0', broadcast: '203.0.113.255', netmask: '255.255.255.0', wildcard: '0.0.0.255',
      addressRange: { first: '203.0.113.0', last: '203.0.113.255' }, totalAddresses: 256,
      usableRange: { first: '203.0.113.1', last: '203.0.113.254' }, usableAddresses: 254,
      hostConvention: 'Conventional hosts exclude network and broadcast addresses.',
    })
    expect(JSON.parse(calculateIpv4Cidr('203.0.113.0/24')).hostBitsSet).toBe(false)
  })

  it('handles /0 with exact unsigned arithmetic across the entire IPv4 address space', () => {
    expect(JSON.parse(calculateIpv4Cidr('255.255.255.255/0'))).toMatchObject({
      network: '0.0.0.0', normalizedCidr: '0.0.0.0/0', hostBitsSet: true,
      broadcast: '255.255.255.255', netmask: '0.0.0.0', wildcard: '255.255.255.255',
      addressRange: { first: '0.0.0.0', last: '255.255.255.255' }, totalAddresses: 4_294_967_296,
      usableRange: { first: '0.0.0.1', last: '255.255.255.254' }, usableAddresses: 4_294_967_294,
    })
  })

  it('keeps the high bit unsigned for /1 and a high-valued /32', () => {
    expect(JSON.parse(calculateIpv4Cidr('255.255.255.255/1'))).toMatchObject({
      network: '128.0.0.0', broadcast: '255.255.255.255', netmask: '128.0.0.0', wildcard: '127.255.255.255',
      totalAddresses: 2_147_483_648, usableAddresses: 2_147_483_646,
    })
    expect(JSON.parse(calculateIpv4Cidr('255.255.255.255/32'))).toMatchObject({
      network: '255.255.255.255', broadcast: null, netmask: '255.255.255.255', wildcard: '0.0.0.0',
      usableRange: { first: '255.255.255.255', last: '255.255.255.255' }, usableAddresses: 1,
    })
  })

  it('uses conventional /30, RFC 3021 /31, and single-host /32 rules', () => {
    expect(JSON.parse(calculateIpv4Cidr('192.0.2.5/30'))).toMatchObject({
      network: '192.0.2.4', broadcast: '192.0.2.7', totalAddresses: 4, usableAddresses: 2,
      usableRange: { first: '192.0.2.5', last: '192.0.2.6' },
    })
    expect(JSON.parse(calculateIpv4Cidr('192.0.2.5/31'))).toMatchObject({
      normalizedCidr: '192.0.2.4/31', hostBitsSet: true, network: '192.0.2.4', broadcast: null,
      netmask: '255.255.255.254', wildcard: '0.0.0.1', totalAddresses: 2, usableAddresses: 2,
      addressRange: { first: '192.0.2.4', last: '192.0.2.5' },
      usableRange: { first: '192.0.2.4', last: '192.0.2.5' },
    })
    expect(calculateIpv4Cidr('192.0.2.5')).toBe(calculateIpv4Cidr('192.0.2.5/32'))
    expect(JSON.parse(calculateIpv4Cidr('192.0.2.5'))).toMatchObject({
      normalizedCidr: '192.0.2.5/32', hostBitsSet: false, broadcast: null,
      totalAddresses: 1, usableAddresses: 1, usableRange: { first: '192.0.2.5', last: '192.0.2.5' },
    })
  })

  it('matches an independent BigInt mask oracle for every prefix and unsigned boundary addresses', () => {
    const format = (value: bigint) => [24n, 16n, 8n, 0n].map((shift) => ((value >> shift) & 255n).toString()).join('.')
    for (const address of [0n, 1n, 0x7fff_ffffn, 0x8000_0000n, 0xcb00_7181n, 0xffff_ffffn]) {
      for (let prefix = 0; prefix <= 32; prefix += 1) {
        const wildcard = (1n << BigInt(32 - prefix)) - 1n
        const mask = 0xffff_ffffn ^ wildcard
        const first = address & mask
        const last = first | wildcard
        const result = JSON.parse(calculateIpv4Cidr(`${format(address)}/${prefix}`))
        expect(result).toMatchObject({
          network: format(first), netmask: format(mask), wildcard: format(wildcard),
          totalAddresses: Number(wildcard + 1n), hostBitsSet: address !== first,
          addressRange: { first: format(first), last: format(last) },
          broadcast: prefix < 31 ? format(last) : null,
          usableRange: { first: format(prefix < 31 ? first + 1n : first), last: format(prefix < 31 ? last - 1n : last) },
          usableAddresses: Number(prefix < 31 ? wildcard - 1n : wildcard + 1n),
        })
      }
    }
  })

  it.each([
    '', ' ', '127.1', '1.2.3', '1.2.3.4.5', '01.2.3.4', '1.02.3.4', '1.2.003.4', '1.2.3.04',
    '+1.2.3.4', '-1.2.3.4', '0x7f.0.0.1', '0x7f000001', '2130706433', '1e2.0.0.1',
    '1.2.3.4/', '1.2.3.4/-1', '1.2.3.4/+24', '1.2.3.4/024', '1.2.3.4/00',
    '1.2.3.4/24.0', '1.2.3.4/2e1', '1.2.3.4/255.255.255.0', '1.2.3.4/24/24',
    '1.2.3.4 /24', '1.2.3.4/ 24', '1. 2.3.4', '1.2.3.4\n2.3.4.5',
    '::1', '::ffff:192.0.2.1', 'example.com/24', 'https://192.0.2.1/24',
    '\uff11.2.3.4', '1\uFF0E2.3.4', '\u00a01.2.3.4', '\uFEFF1.2.3.4', '1.2.3.4\u2028', '\ud800',
  ])('rejects ambiguous/partial IPv4, invalid prefixes, Unicode, and network targets %j', (input) => {
    expect(() => calculateIpv4Cidr(input)).toThrow('Enter four decimal IPv4 octets')
  })

  it.each(['256.0.0.1', '1.999.3.4', '1.2.256.4', '1.2.3.999'])('rejects out-of-range decimal octets %s', (input) => {
    expect(() => calculateIpv4Cidr(input)).toThrow('from 0 to 255')
  })

  it.each(['1.2.3.4/33', '1.2.3.4/99'])('rejects out-of-range prefixes %s', (input) => {
    expect(() => calculateIpv4Cidr(input)).toThrow('from 0 to 32')
  })

  it('enforces the exact inclusive input budget and complete output bound', () => {
    const query = '192.0.2.129/24'
    const input = ' '.repeat(64 - query.length) + query
    expect(calculateIpv4Cidr(input)).toBe(calculateIpv4Cidr(query))
    expect(() => calculateIpv4Cidr(input + ' ')).toThrow('at most 64 input UTF-16 code units')
    expect(calculateIpv4Cidr('255.255.255.255/32').length).toBeLessThanOrEqual(4_096)
  })

  it('runs the literal example through lazy dispatch and exports complete JSON', async () => {
    const result = await runTool('ipv4-cidr', toolExample('ipv4-cidr', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(JSON.parse(result.text)).toMatchObject({ normalizedCidr: '192.0.2.0/24', hostBitsSet: true, totalAddresses: 256 })
    expect(result.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    await expect(runTool('ipv4-cidr', '192.0.2.1/33', DEFAULT_SETTINGS)).rejects.toThrow('from 0 to 32')
  })
})
