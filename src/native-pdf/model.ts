import { NATIVE_LIMITS, NativePdfError, parsePagePlan, validateDescriptor } from '../../shared/native-pdf'
import type { NativeJobDescriptor, PdfOperation } from '../../shared/native-pdf'
import { validateFile } from '../files/core'

export function validatePdfSelection(selection: readonly File[] | FileList, multiple: boolean): File[] {
  if (!Number.isSafeInteger(selection.length) || selection.length < 1 || selection.length > (multiple ? NATIVE_LIMITS.files : 1)) {
    throw new Error(multiple ? 'Choose 2-8 individual PDFs in the order you want to merge.' : 'Choose exactly one PDF.')
  }
  const files = Array.from(selection)
  let total = 0
  for (const file of files) {
    validateFile(file)
    if (file.size === 0) throw new Error('Empty files are not PDFs. Choose a nonempty PDF.')
    total += file.size
    if (total > NATIVE_LIMITS.inputBytes) throw new Error('Selected PDFs must total at most 32 MiB (33,554,432 bytes).')
    if (file.webkitRelativePath) throw new Error('Folders are not supported. Choose individual PDFs.')
  }
  return files
}

export function pdfDescriptor(operation: PdfOperation, files: readonly File[], pageText: string): NativeJobDescriptor {
  validatePdfSelection(files, operation === 'merge')
  if (operation === 'merge' && files.length < 2) throw new NativePdfError('invalid_descriptor', 'Choose at least two PDFs to merge.')
  return validateDescriptor({
    operation,
    inputs: files.map((file) => ({ bytes: file.size })),
    ...(operation === 'merge' ? {} : { pages: parsePagePlan(pageText, operation) }),
  })
}
