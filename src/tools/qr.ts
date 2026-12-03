import QRCode from 'qrcode'
import { assertWellFormed } from './text'

export const QR_INPUT_BYTES = 2000
export const QR_DIMENSIONS = [256, 512, 1024] as const
export type QrDimension = typeof QR_DIMENSIONS[number]

export interface QrCode {
  size: number
  modules: readonly number[]
  path: string
  dimension: QrDimension
}

export function generateQr(input: string, dimension: QrDimension): QrCode {
  if (!input.length) throw new Error('Enter text or a URL to encode as a QR code.')
  assertWellFormed(input)
  if (new TextEncoder().encode(input).length > QR_INPUT_BYTES) {
    throw new Error('QR payloads accept at most 2,000 UTF-8 bytes. Reduce the input; nothing has been truncated.')
  }
  if (!QR_DIMENSIONS.includes(dimension)) throw new Error('Choose a QR export size of 256, 512, or 1,024 pixels.')

  const { modules } = QRCode.create(input, { errorCorrectionLevel: 'M' })
  const path: string[] = []
  for (let row = 0; row < modules.size; row += 1) {
    let column = 0
    while (column < modules.size) {
      if (!modules.get(row, column)) {
        column += 1
        continue
      }
      const start = column
      while (column < modules.size && modules.get(row, column)) column += 1
      path.push(`M${start + 4} ${row + 4}h${column - start}v1H${start + 4}z`)
    }
  }
  return { size: modules.size, modules: Array.from(modules.data), path: path.join(''), dimension }
}

export function qrSvgBlob(qr: QrCode): Blob {
  const side = qr.size + 8
  // Only encoder-generated coordinates enter the SVG; payload text is never markup.
  return new Blob([
    `<svg xmlns="http://www.w3.org/2000/svg" width="${qr.dimension}" height="${qr.dimension}" viewBox="0 0 ${side} ${side}"><path fill="#fff" d="M0 0h${side}v${side}H0z"/><path fill="#000" shape-rendering="crispEdges" d="${qr.path}"/></svg>`,
  ], { type: 'image/svg+xml' })
}

export async function qrPngBlob(qr: QrCode): Promise<Blob> {
  const canvas = document.createElement('canvas')
  if (typeof canvas.toBlob !== 'function') throw new Error('This browser cannot export PNG. Download SVG instead.')
  canvas.width = qr.dimension
  canvas.height = qr.dimension
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This browser cannot create a PNG canvas. Download SVG instead.')
  const scale = Math.floor(qr.dimension / (qr.size + 8))
  const offset = Math.floor((qr.dimension - qr.size * scale) / 2)
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#000000'
  qr.modules.forEach((value, index) => {
    if (value) context.fillRect(offset + (index % qr.size) * scale, offset + Math.floor(index / qr.size) * scale, scale, scale)
  })
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob || blob.type !== 'image/png') {
        reject(new Error('The browser did not produce an image/png file. Download SVG instead.'))
      } else {
        resolve(blob)
      }
    }, 'image/png')
  })
}
