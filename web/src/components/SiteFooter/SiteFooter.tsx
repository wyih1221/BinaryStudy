export function SiteFooter() {
  return (
    <footer className="bh-site-foot">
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
