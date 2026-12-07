import { useReveal } from '../../lib/useReveal'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { Link } from 'react-router-dom'
import { useAssistantName } from '../../stores/assistant'
import styles from './AssistantPage.module.css'

export function AssistantPage() {
  const contentRef = useReveal()
  const name = useAssistantName()

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ background: 'var(--color-bg)' }}>
      <div ref={contentRef} className="app-page-content">
        <div className={`v3-page-head ${styles.heading}`}>
          <h1 className="flex items-center gap-2">
            <PageTitleIcon route="/assistant" />
            <span>{name}</span>
          </h1>
          <Link to="/settings#assistant-name" className="flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-bold text-white v41-btn-grape">自定义名称</Link>
        </div>
        <section className={styles.panel} aria-label="助手对话">
          <div className={styles.conversation}>
            <div className={styles.icon} aria-hidden="true">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M7.9 20.5 2 22l1.5-5.9a10 10 0 1 1 4.4 4.4Z" />
                <path d="M8 12h.01M12 12h.01M16 12h.01" />
              </svg>
            </div>
            <h2>开始一段学习对话</h2>
            <p>可以在这里提问、请助手讲题，或梳理复习思路。</p>
          </div>
          <div className={styles.composer}>
            <label htmlFor="assistant-message">消息</label>
            <textarea id="assistant-message" className="bh-textarea" rows={2} placeholder="输入你的问题…" aria-describedby="assistant-status" disabled />
            <div className={styles.composerActions}>
              <p id="assistant-status">对话服务待接入</p>
              <button type="button" className="bh-btn bh-btn-grape" disabled>发送</button>
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}
