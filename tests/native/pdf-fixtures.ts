interface FixtureOptions {
  catalog?: string
  page?: string
  objects?: readonly string[]
  infoObject?: number
  brokenXref?: boolean
}

export function markerPdf(markers: readonly string[], options: FixtureOptions = {}): Buffer {
  if (!markers.length || markers.some((marker) => !/^[A-Z][A-Z0-9 -]{0,60}$/.test(marker))) throw new Error('Invalid synthetic PDF marker')
  const pages = markers.map((_marker, index) => `${4 + index * 2} 0 R`)
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R ${options.catalog ?? ''} >>`,
    `<< /Type /Pages /Count ${markers.length} /Kids [${pages.join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  for (const [index, marker] of markers.entries()) {
    const stream = `BT /F1 24 Tf 72 720 Td (${marker}) Tj ET\n`
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + index * 2} 0 R ${options.page ?? ''} >>`,
      `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`,
    )
  }
  objects.push(...options.objects ?? [])
  const parts = ['%PDF-1.7\n']
  const offsets = [0]
  let length = Buffer.byteLength(parts[0]!)
  for (const [index, object] of objects.entries()) {
    offsets.push(length)
    const part = `${index + 1} 0 obj\n${object}\nendobj\n`
    parts.push(part)
    length += Buffer.byteLength(part)
  }
  const xref = length
  parts.push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`)
  for (const offset of offsets.slice(1)) parts.push(`${String(offset).padStart(10, '0')} 00000 n \n`)
  parts.push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${options.infoObject ? ` /Info ${options.infoObject} 0 R` : ''} >>\nstartxref\n${options.brokenXref ? 1 : xref}\n%%EOF\n`)
  return Buffer.from(parts.join(''), 'ascii')
}
