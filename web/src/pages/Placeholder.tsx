import { Link } from 'react-router-dom'
import { Brand } from '../components/Brand/Brand'
import styles from './Placeholder.module.css'

interface PlaceholderProps {
  title: string
  note: string
}

export function PlaceholderPage({ title, note }: PlaceholderProps) {
  return (
    <main className={styles.wrap}>
      <div className={styles.card}>
        <Brand size={34} />
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.note}>{note}</p>
        <Link className={styles.back} to="/">
          返回首页
        </Link>
      </div>
    </main>
  )
}
