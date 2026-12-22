import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react'

type SearchInputProps = ComponentPropsWithoutRef<'input'> & {
  onClear?: () => void
  trailing?: ReactNode
  landmark?: boolean
}

function SearchIcon() {
  return (
    <svg className="v41-tb-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </svg>
  )
}

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(function SearchInput(
  { className, onClear, trailing, landmark, type = 'search', ...props }, ref,
) {
  return (
    <span className={className ? `v41-tb-search ${className}` : 'v41-tb-search'}
      role={landmark ? 'search' : undefined}
      data-native-clear={type === 'search' && !onClear ? '' : undefined}>
      <SearchIcon />
      <input {...props} type={type} ref={ref} className="v41-tb-input" />
      {onClear && props.value !== '' && (
        <button type="button" className="v41-tb-clear" aria-label="清空搜索" onClick={onClear}>
          <span aria-hidden="true">×</span>
        </button>
      )}
      {trailing}
    </span>
  )
})
