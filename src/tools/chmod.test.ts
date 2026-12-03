import { describe, expect, it } from 'vitest'
import { calculateChmod } from './chmod'
import { DEFAULT_SETTINGS, runTool, toolExample } from './catalog'

describe('chmod octal and symbolic calculator', () => {
  it('reports canonical octal, nine symbolic positions, and user/group/other and special flags', () => {
    expect(JSON.parse(calculateChmod(' \t4750\r\n'))).toEqual({
      octal: '4750', symbolic: 'rwsr-x---',
      user: { read: true, write: true, execute: true },
      group: { read: true, write: false, execute: true },
      other: { read: false, write: false, execute: false },
      special: { setuid: true, setgid: false, sticky: false },
    })
  })

  it.each([
    ['0000', '---------'], ['0001', '--------x'], ['0644', 'rw-r--r--'], ['0755', 'rwxr-xr-x'],
    ['4000', '--S------'], ['4100', '--s------'], ['2000', '-----S---'], ['2010', '-----s---'],
    ['1000', '--------T'], ['1001', '--------t'], ['1777', 'rwxrwxrwt'], ['2750', 'rwxr-s---'],
    ['7000', '--S--S--T'], ['7777', 'rwsrwsrwt'],
  ])('round-trips permission bits %s and %s', (octal, symbolic) => {
    expect(JSON.parse(calculateChmod(octal))).toMatchObject({ octal, symbolic })
    expect(JSON.parse(calculateChmod(symbolic))).toMatchObject({ octal, symbolic })
  })

  it('treats a three-digit value as ordinary permissions without special bits', () => {
    expect(calculateChmod('755')).toBe(calculateChmod('0755'))
    expect(JSON.parse(calculateChmod('000')).special).toEqual({ setuid: false, setgid: false, sticky: false })
  })

  it('round-trips all 4,096 permission and special-bit combinations without dropping bits', () => {
    for (let value = 0; value <= 0o7777; value += 1) {
      const octal = value.toString(8).padStart(4, '0')
      const result = JSON.parse(calculateChmod(octal))
      expect(result.octal).toBe(octal)
      expect(JSON.parse(calculateChmod(result.symbolic))).toEqual(result)
    }
  })

  it.each([
    '', ' ', '0', '77', '00000', '888', '0788', '0o755', '0x1ed', '+755', '-755', '7.55',
    '7 55', '0755\n0644', 'u+rwx', 'a+x', 'chmod 755 file', 'drwxr-xr-x', '-rwxr-xr-x',
    'rwxrwxrwx+', 'rwxrwxrw', 'rwxrwxrwxx', 'rwxrwxrwS', 'rwt------', '-----t---',
    'srwx-----', 'rwxrwXrwx', 'rwxRwxrwx', 'wrxr-xr-x', 'rwxr\u2013xr-x',
    '\uff17\uff15\uff15', '\u00a0755', '\uFEFF755', '755\u2028', '\ud800',
    '<img src="https://never-fetch.example">',
  ])('rejects invalid digits, reordered bits, commands, prefixes, and Unicode %j', (input) => {
    expect(() => calculateChmod(input)).toThrow('Enter exactly three or four octal digits')
  })

  it('enforces the exact inclusive input budget and returns a complete bounded JSON result', () => {
    const input = ' '.repeat(61) + '755'
    expect(calculateChmod(input)).toBe(calculateChmod('0755'))
    expect(() => calculateChmod(input + ' ')).toThrow('at most 64 input UTF-16 code units')
    expect(calculateChmod('7777').length).toBeLessThanOrEqual(4_096)
  })

  it('runs the literal example through lazy dispatch with a JSON download contract', async () => {
    const result = await runTool('chmod', toolExample('chmod', DEFAULT_SETTINGS), DEFAULT_SETTINGS)
    expect(JSON.parse(result.text)).toMatchObject({ octal: '4755', symbolic: 'rwsr-xr-x', special: { setuid: true } })
    expect(result.download).toEqual({ extension: 'json', mimeType: 'application/json' })
    await expect(runTool('chmod', 'u+x', DEFAULT_SETTINGS)).rejects.toThrow('Enter exactly')
  })
})
