import clsx from 'clsx'

/**
 * 全站页脚：版权 + 备案号。
 *
 * 备案号按工信部要求链接到 beian.miit.gov.cn。
 * shell 页面的正文有 260px 侧栏偏移，页脚用 is-shell 跟上；登录/注册等独立页不加。
 */
export function SiteFooter({ shell = false }: { shell?: boolean }) {
  return (
    <footer className={clsx('bh-site-foot', shell && 'is-shell')}>
      <span>© {new Date().getFullYear()} 二进制书房</span>
      <span className="bh-site-foot-sep" aria-hidden="true">
        ·
      </span>
      <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">
        鲁ICP备2026075431号-1
      </a>
    </footer>
  )
}
