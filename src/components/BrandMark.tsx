export function BrandMark({ size = 24, className = '' }: { size?: number; className?: string }) {
  return (
    <svg className={`brand-mark ${className}`.trim()} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect className="brand-mark-primary" x="2" y="2" width="9" height="9" rx="2" />
      <rect className="brand-mark-muted" x="13" y="2" width="9" height="9" rx="2" />
      <rect className="brand-mark-muted" x="2" y="13" width="9" height="9" rx="2" />
      <rect className="brand-mark-secondary" x="13" y="13" width="9" height="9" rx="2" />
    </svg>
  )
}
