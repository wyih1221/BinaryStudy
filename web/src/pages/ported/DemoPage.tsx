/* 由 scripts/port-wenguo.mjs 从 wenguo/html/demo.html 转换而来，请勿手改结构 */
import { useReveal } from "../../lib/useReveal"

export function DemoPage() {
  const contentRef = useReveal()
  return (
      <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ "backgroundColor": "var(--color-bg)" }}>
      <div ref={contentRef} className="flex min-h-screen items-center justify-center px-6">
      <div className="flex flex-col items-center text-center"><svg xmlns="http://www.w3.org/2000/svg" width="24"
      height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-circle-alert size-10"
      aria-hidden="true" style={{ "color": "var(--state-error)" }}>
      <circle cx="12" cy="12" r="10"></circle>
      <line x1="12" x2="12" y1="8" y2="12"></line>
      <line x1="12" x2="12.01" y1="16" y2="16"></line>
      </svg>
      <p className="mt-4 text-[15px] font-medium" style={{ "color": "var(--color-text-primary)" }}>题目加载失败</p><button
      type="button" className="mt-5"
      style={{ "boxShadow": "3px 3px 0 var(--ink)", "borderRadius": "9999px" }}><span
      className="flex items-center gap-2 px-5 py-2.5 text-[14px] font-bold"
      style={{ "color": "var(--ink)" }}><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"
      viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-arrow-left size-4"
      aria-hidden="true">
      <path d="m12 19-7-7 7-7"></path>
      <path d="M19 12H5"></path>
      </svg>返回</span></button>
      </div>
      </div>
      </main>
  )
}
