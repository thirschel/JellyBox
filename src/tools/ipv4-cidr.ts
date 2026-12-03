function ipv4(value: number): string {
  return [24, 16, 8, 0].map((exponent) => Math.floor(value / 2 ** exponent) % 256).join('.')
}

export function calculateIpv4Cidr(input: string): string {
  if (input.length > 64) {
    throw new Error('IPv4/CIDR accepts at most 64 input UTF-16 code units, including surrounding whitespace.')
  }
  const value = input.replace(/^[\x09-\x0d\x20]+|[\x09-\x0d\x20]+$/g, '')
  const match = /^((?:0|[1-9][0-9]{0,2})(?:\.(?:0|[1-9][0-9]{0,2})){3})(?:\/(0|[1-9][0-9]?))?$/.exec(value)
  if (!match?.[1]) {
    throw new Error('Enter four decimal IPv4 octets (0-255), optionally followed by /0 through /32. Plain IPv4 means /32. No leading zeros, internal whitespace, netmask notation, or IPv6.')
  }
  const address = match[1]
  const octets = address.split('.').map(Number)
  if (octets.some((octet) => octet > 255)) {
    throw new Error('Each IPv4 octet must be a decimal integer from 0 to 255.')
  }
  const prefixLength = match[2] === undefined ? 32 : Number(match[2])
  if (prefixLength > 32) {
    throw new Error('The IPv4 CIDR prefix must be a decimal integer from 0 to 32 without leading zeros.')
  }
  const numericAddress = octets.reduce((total, octet) => total * 256 + octet, 0)
  const totalAddresses = 2 ** (32 - prefixLength)
  const first = Math.floor(numericAddress / totalAddresses) * totalAddresses
  const last = first + totalAddresses - 1
  const network = ipv4(first)
  const hasBroadcast = prefixLength < 31
  const output = JSON.stringify({
    address,
    prefixLength,
    normalizedCidr: `${network}/${prefixLength}`,
    hostBitsSet: numericAddress !== first,
    network,
    broadcast: hasBroadcast ? ipv4(last) : null,
    netmask: ipv4(2 ** 32 - totalAddresses),
    wildcard: ipv4(totalAddresses - 1),
    addressRange: { first: network, last: ipv4(last) },
    totalAddresses,
    usableRange: { first: ipv4(hasBroadcast ? first + 1 : first), last: ipv4(hasBroadcast ? last - 1 : last) },
    usableAddresses: hasBroadcast ? totalAddresses - 2 : totalAddresses,
    hostConvention: prefixLength === 31 ? 'RFC 3021 point-to-point: both addresses count as hosts.'
      : prefixLength === 32 ? 'Single-host route.'
        : 'Conventional hosts exclude network and broadcast addresses.',
  }, null, 2)
  if (output.length > 4_096) {
    throw new Error('The complete IPv4/CIDR result exceeds 4,096 output UTF-16 code units. Nothing was truncated.')
  }
  return output
}
