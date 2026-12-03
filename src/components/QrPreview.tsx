import type { QrCode } from '../tools/qr'

export function QrPreview({ qr }: { qr: QrCode }) {
  const side = qr.size + 8
  return <div className="qr-preview">
    <svg role="img" aria-label="Generated QR code" width={qr.dimension} height={qr.dimension} viewBox={`0 0 ${side} ${side}`} shapeRendering="crispEdges">
      <path fill="#ffffff" d={`M0 0h${side}v${side}H0z`} />
      <path fill="#000000" d={qr.path} />
    </svg>
    <p>{qr.dimension.toLocaleString()} x {qr.dimension.toLocaleString()} pixels on export. Check the code with your intended scanner before sharing.</p>
  </div>
}
