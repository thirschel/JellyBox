export function BrandMark({ size = 24, className = '' }: { size?: number; className?: string }) {
  return (
    <svg className={`brand-mark ${className}`.trim()} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path className="brand-mark-body" d="M7.1,2.1H15.8C17.3,2.1,18.4,2.6,19.5,3.6L20.4,4.5C21.1,5.1,21.4,6,21.4,7.1L22.5,17.3C22.7,19.5,21.4,21,19.1,21.6C15,22.5,8.3,22.5,4.5,21.4C2.3,20.6,1.5,19.1,1.9,16.9L2.9,7.1C3,5.6,3.4,4.5,4.5,3.8L5.6,2.8Q6.3,2.1,7.1,2.1Z" />
      <path className="brand-mark-side" d="M16.5,8.3L20.6,6.4L21.8,17.3Q22.1,20,18.3,20.7L17.6,20.9Q18,17,16.5,8.3Z" />
      <path className="brand-mark-lid" d="M7.1,2.6H15.6C17,2.6,17.8,3.1,18.8,3.9L20.2,5.1Q20.7,5.6,19.6,6.1L16.9,7.5Q16.3,7.8,15.2,7.7L4.9,6.5Q3.3,6.3,3.9,5.3L6,3.2Q6.5,2.6,7.1,2.6Z" />
      <path className="brand-mark-shine" d="M5.2,4.9L7.4,3.4H10.7V4.4H7.7L5.8,5.7Z" />
      <g className="brand-mark-face">
        <circle cx="8" cy="14" r="1.2" />
        <circle cx="13.5" cy="14" r="1.2" />
        <path d="M9,16.3Q10.7,18.8,12.5,16.3L11.7,15.8Q10.7,17.3,9.8,15.8Z" />
      </g>
    </svg>
  )
}
