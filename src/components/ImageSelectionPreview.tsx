import { useLayoutEffect, useState } from 'react'
import type { CropRectangle, ImageSourcePreview } from '../images/core'

export function ImageSelectionPreview({ image, rectangle, isCurrentSource, publishWhenCurrent }: {
  image: ImageSourcePreview
  rectangle: CropRectangle | null
  isCurrentSource: () => boolean
  publishWhenCurrent: (publish: () => void) => () => void
}) {
  const [owned, setOwned] = useState<{ image: ImageSourcePreview; url: string } | null>(null)
  const [failure, setFailure] = useState<{ image: ImageSourcePreview; message: string } | null>(null)

  useLayoutEffect(() => {
    setOwned(null)
    setFailure(null)
    let url = ''
    const discardPublication = publishWhenCurrent(() => {
      if (!isCurrentSource()) return
      try {
        url = URL.createObjectURL(image.preview.blob)
        if (isCurrentSource()) setOwned({ image, url })
        else { URL.revokeObjectURL(url); url = '' }
      } catch {
        if (isCurrentSource()) setFailure({ image, message: 'This browser could not create the local source-preview URL. Load the preview again in a current browser.' })
      }
    })
    return () => {
      discardPublication()
      if (url) URL.revokeObjectURL(url)
    }
  }, [image, publishWhenCurrent])

  const currentUrl = owned?.image === image ? owned.url : null
  const currentFailure = failure?.image === image ? failure.message : null
  const { source, preview } = image
  return <figure className="image-preview image-source-preview">
    {currentUrl && <div className="image-preview-surface">
      <div className="image-selection-image">
        <img
          src={currentUrl}
          alt="Validated oriented source thumbnail"
          width={Math.min(preview.width, preview.width * 320 / preview.height)}
          height={Math.min(preview.height, 320)}
          onError={() => {
            if (isCurrentSource()) setFailure({ image, message: 'The browser could not display the validated source thumbnail. Load the preview again in a current browser.' })
          }}
        />
        {rectangle && <svg className="image-crop-selection" aria-hidden="true" viewBox={`0 0 ${source.width} ${source.height}`} preserveAspectRatio="none">
          <path className="image-crop-shade" fillRule="evenodd" d={`M0 0H${source.width}V${source.height}H0Z M${rectangle.x} ${rectangle.y}H${rectangle.x + rectangle.width}V${rectangle.y + rectangle.height}H${rectangle.x}Z`} />
          <rect className="image-crop-outline image-crop-contrast" x={rectangle.x} y={rectangle.y} width={rectangle.width} height={rectangle.height} />
          <rect className="image-crop-outline" x={rectangle.x} y={rectangle.y} width={rectangle.width} height={rectangle.height} />
        </svg>}
      </div>
    </div>}
    <figcaption>
      Oriented source: {source.width.toLocaleString()} x {source.height.toLocaleString()} px.
      {' '}{preview.width.toLocaleString()} x {preview.height.toLocaleString()} px / {preview.blob.size.toLocaleString()} bytes validated PNG thumbnail; the display may be smaller. Controls use source pixels.
      {source.orientation !== 1 && ' EXIF orientation applied before selection.'}
    </figcaption>
    {currentFailure && <p className="action-notice failed" role="alert">{currentFailure}</p>}
  </figure>
}
