import { Select } from '@base-ui/react/select'
import styles from './DropdownSelect.module.css'

interface DropdownSelectProps<T extends string | number> {
  id?: string
  label?: string
  className?: string
  disabled?: boolean
  items: { value: T; label: string; disabled?: boolean }[]
  value: T | null | undefined
  onValueChange: (value: T) => void
}

export function DropdownSelect<T extends string | number>({ id, label, className, disabled, items, value, onValueChange }: DropdownSelectProps<T>) {
  return (
    <Select.Root<T> items={items} value={value ?? null} disabled={disabled} modal={false} onValueChange={(next) => {
      if (next !== null) onValueChange(next)
    }}>
      <Select.Trigger id={id} className={[styles.comboBtn, className].filter(Boolean).join(' ')} aria-label={label}>
        <Select.Value className={styles.triggerValue} placeholder="请选择" />
        <Select.Icon className={styles.triggerIcon}>
          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor"
            strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner className={styles.positioner} align="end" sideOffset={5} alignItemWithTrigger={false}>
          <Select.Popup className={styles.comboMenu} aria-label={label}>
            {items.map((item) => (
              <Select.Item className={styles.comboOpt} key={item.value} value={item.value} disabled={item.disabled}>
                <Select.ItemText>{item.label}</Select.ItemText>
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  )
}
