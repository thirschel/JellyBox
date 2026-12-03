const CONTROL_NAMES = [
  'NUL', 'SOH', 'STX', 'ETX', 'EOT', 'ENQ', 'ACK', 'BEL',
  'BS', 'HT', 'LF', 'VT', 'FF', 'CR', 'SO', 'SI',
  'DLE', 'DC1', 'DC2', 'DC3', 'DC4', 'NAK', 'SYN', 'ETB',
  'CAN', 'EM', 'SUB', 'ESC', 'FS', 'GS', 'RS', 'US',
] as const

export function asciiReference(input: string): string {
  if (input.length > 64) {
    throw new Error('ASCII lookup accepts at most 64 input code units, including surrounding whitespace.')
  }
  const query = input.replace(/^[\x09-\x0d\x20]+|[\x09-\x0d\x20]+$/g, '')
  if (query && (!/^[0-9]{1,3}$/.test(query) || Number(query) > 127)) {
    throw new Error('Enter one decimal ASCII code from 0 to 127, or leave the input empty for the full table.')
  }
  const codes = query ? [Number(query)] : Array.from({ length: 128 }, (_, code) => code)
  const rows = codes.map((code) => {
    const character = code < 32 ? CONTROL_NAMES[code] : code === 32 ? 'SPACE' : code === 127 ? 'DEL' : JSON.stringify(String.fromCharCode(code))
    return `${code.toString().padStart(3)}  ${code.toString(16).toUpperCase().padStart(2, '0')}   ${code.toString(8).padStart(3, '0')}  ${code.toString(2).padStart(8, '0')}  ${character}`
  })
  return ['Dec  Hex  Oct  Binary    Character', ...rows].join('\n')
}
