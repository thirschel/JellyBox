import { describe, expect, it } from 'vitest'
import { NATIVE_LIMITS, NativePdfError, parsePagePlan, validateActualPages, validateDescriptor } from './native-pdf'

describe('native PDF admission', () => {
  it('preserves explicit extract order and expands only bounded forward ranges', () => {
    expect(parsePagePlan('5, 1-3, 7', 'extract')).toEqual([5, 1, 2, 3, 7])
    expect(parsePagePlan('1-1000', 'extract')).toHaveLength(1000)
    expect(parsePagePlan('3,1,2', 'reorder')).toEqual([3, 1, 2])
  })

  it.each(['', '0', '1,', '3-1', '1-1001', '1,1', '1-3,3', '1.0', 'z', '1:2', '-1', '01', '1e2'])(
    'rejects invalid or ambiguous extraction syntax %s', (value) => {
      expect(() => parsePagePlan(value, 'extract')).toThrow(NativePdfError)
    },
  )

  it('rejects ranges in an exact permutation and bounds plans before expansion', () => {
    expect(() => parsePagePlan('1-3', 'reorder')).toThrow(NativePdfError)
    expect(() => parsePagePlan('1,'.repeat(8000), 'extract')).toThrow(NativePdfError)
    expect(() => parsePagePlan(Array(1001).fill('1').join(','), 'extract')).toThrow(NativePdfError)
  })

  it('accepts inclusive source limits, but no filenames, extra fields or implied inputs', () => {
    const descriptor = { operation: 'merge', inputs: [{ bytes: NATIVE_LIMITS.fileBytes }, { bytes: NATIVE_LIMITS.fileBytes }] }
    expect(validateDescriptor(descriptor)).toEqual(descriptor)
    for (const invalid of [
      { ...descriptor, filename: '../../input.pdf' },
      { ...descriptor, inputs: [{ bytes: 1, path: '/etc/passwd' }, { bytes: 1 }] },
      { ...descriptor, inputs: [{ bytes: 0 }, { bytes: 1 }] },
      { ...descriptor, inputs: [{ bytes: NATIVE_LIMITS.fileBytes + 1 }, { bytes: 1 }] },
      { ...descriptor, inputs: Array(9).fill({ bytes: 1 }) },
      { ...descriptor, inputs: [{ bytes: 1 }] },
      { ...descriptor, pages: [1] },
      { operation: 'extract', inputs: [{ bytes: 1 }] },
      { operation: 'reorder', inputs: [{ bytes: 1 }], pages: [1, 1] },
      { operation: 'exec', inputs: [{ bytes: 1 }] },
    ]) expect(() => validateDescriptor(invalid)).toThrow(NativePdfError)
  })

  it('validates actual page budgets and exact reorder membership after inspection', () => {
    const source = [{ bytes: 10 }]
    expect(validateActualPages(validateDescriptor({ operation: 'reorder', inputs: source, pages: [3, 1, 2] }), [3])).toBe(3)
    expect(() => validateActualPages(validateDescriptor({ operation: 'reorder', inputs: source, pages: [2, 1] }), [3])).toThrow(NativePdfError)
    expect(() => validateActualPages(validateDescriptor({ operation: 'extract', inputs: source, pages: [4] }), [3])).toThrow(NativePdfError)
    expect(() => validateActualPages(validateDescriptor({ operation: 'merge', inputs: [{ bytes: 1 }, { bytes: 1 }] }), [500, 501])).toThrow(NativePdfError)
  })
})
