import { Select } from '@base-ui/react/select'
import styles from './DropdownSelect.module.css'

interface DropdownSelectProps<T extends string | number> {
  label: string
  items: { value: T; label: string }[]
  value: T
  onValueChange: (value: T) => void
}

export function DropdownSelect<T extends string | number>({ label, items, value, onValueChange }: DropdownSelectProps<T>) {
  return (
    <Select.Root<T> items={items} value={value} modal={false} onValueChange={(next) => {
      if (next !== null) onValueChange(next)
    }}>
      <Select.Trigger className={styles.comboBtn} aria-label={label}>
        <Select.Value />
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
              <Select.Item className={styles.comboOpt} key={item.value} value={item.value}>
                <Select.ItemText>{item.label}</Select.ItemText>
                <Select.ItemIndicator aria-hidden="true">✓</Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  )
}
