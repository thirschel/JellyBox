export const IMAGE_TOOLS = [
  { id: 'image-resize', name: 'Image resize', glyph: 'w:h', category: 'Images', description: 'Fit a static image within maximum dimensions, preserving its aspect ratio. No enlargement unless you choose it.', action: 'Resize image' },
  { id: 'image-convert', name: 'Image convert', glyph: 'px', category: 'Images', description: 'Re-encode a static PNG, JPEG, or WebP in an explicitly chosen format. Your original stays untouched.', action: 'Convert image' },
  { id: 'image-compress', name: 'Image compress', glyph: '%i', category: 'Images', description: 'Re-encode at the original dimensions with JPEG / WebP quality control. PNG savings are not guaranteed.', action: 'Re-encode image' },
  { id: 'image-crop', name: 'Image crop', glyph: '[ ]', category: 'Images', description: 'Crop an exact pixel rectangle from the oriented image. Preview the selection, then re-encode it locally.', action: 'Crop image' },
  { id: 'image-rotate', name: 'Image rotate', glyph: '90', category: 'Images', description: 'Rotate a static image 90, 180, or 270 degrees clockwise after applying its EXIF orientation.', action: 'Rotate image' },
] as const

export type ImageTool = typeof IMAGE_TOOLS[number]
export type ImageToolId = ImageTool['id']

export function isImageTool(tool: { id: string }): tool is ImageTool {
  return IMAGE_TOOLS.some((item) => item.id === tool.id)
}
