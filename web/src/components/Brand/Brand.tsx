import styles from './Brand.module.css'

interface BrandProps {
  size?: number
}

export function Brand({ size = 40 }: BrandProps) {
  return (
    <div className={styles.brand}>
      <span
        className={styles.logo}
        style={{ width: size, height: size }}
        aria-hidden="true"
      />
      <span>二进制书房</span>
    </div>
  )
}
