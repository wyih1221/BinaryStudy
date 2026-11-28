/* 由 scripts/port-wenguo.mjs 从 wenguo/html/schedule.html 转换而来，请勿手改结构 */
export function SchedulePage() {
  return (
      <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ "backgroundColor": "var(--color-bg)" }}>
      <div className="px-6 pb-8 pt-0 md:px-10 md:py-8">
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <div className="flex items-center gap-3">
      <div>
      <h1 className="flex items-center gap-2 font-display text-2xl font-extrabold text-ink v41-page-title"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-calendar-days size-6" aria-hidden="true" style={{ "color": "var(--grape)" }}><path d="M8 2v4"></path><path d="M16 2v4"></path><rect width="18" height="18" x="3" y="4" rx="2"></rect><path d="M3 10h18"></path><path d="M8 14h.01"></path><path d="M12 14h.01"></path><path d="M16 14h.01"></path><path d="M8 18h.01"></path><path d="M12 18h.01"></path><path d="M16 18h.01"></path></svg>课程表</h1>
      <p className="mt-1 text-[13px] text-ink-soft">AI 识别课表 · 批量添加课程 · 一句话生成日程</p>
      </div>
      <div className="relative"><button
      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-bold transition-all"
      style={{ "backgroundColor": "var(--cream)", "color": "var(--ink)" }}><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
      strokeLinejoin="round" className="lucide lucide-calendar size-3.5" aria-hidden="true">
      <path d="M8 2v4"></path>
      <path d="M16 2v4"></path>
      <rect width="18" height="18" x="3" y="4" rx="2"></rect>
      <path d="M3 10h18"></path>
      </svg>默认课表<svg className="size-3 opacity-60" fill="none" stroke="currentColor"
      viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2"
      d="M19 9l-7 7-7-7"></path>
      </svg></button></div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
      <div className="relative"><input accept="image/*" className="hidden" type="file"/><input accept=".xlsx,.xls"
      className="hidden" type="file"/><button
      className="inline-flex items-center gap-1 rounded-full px-4 py-2 text-[13px] font-bold transition-transform disabled:opacity-60"
      style={{ "backgroundColor": "var(--cream-deep)", "color": "var(--ink)" }}><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
      strokeLinejoin="round" className="lucide lucide-upload size-4" aria-hidden="true">
      <path d="M12 3v12"></path>
      <path d="m17 8-5-5-5 5"></path>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
      </svg>上传课表</button></div><button
      className="inline-flex items-center gap-1 rounded-full px-4 py-2 text-[13px] font-bold transition-transform text-white v41-btn-grape"
      ><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="lucide lucide-plus size-4" aria-hidden="true">
      <path d="M5 12h14"></path>
      <path d="M12 5v14"></path>
      </svg>添加课程</button><button
      className="inline-flex items-center gap-1 rounded-full px-4 py-2 text-[13px] font-bold transition-all"
      aria-pressed="false" title="进入编辑模式，点击课程可修改或删除"
      style={{ "color": "var(--grape-deep)" }}><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="lucide lucide-pencil size-4" aria-hidden="true">
      <path
      d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z">
      </path>
      <path d="m15 5 4 4"></path>
      </svg>编辑模式</button><button
      className="inline-flex items-center gap-1 rounded-full px-4 py-2 text-[13px] font-bold transition-all"
      title="设置开学日期、节次时间与假期"
      style={{ "backgroundColor": "var(--cream-deep, #fef3c7)", "color": "var(--ink)" }}><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="lucide lucide-settings size-4" aria-hidden="true">
      <path
      d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915">
      </path>
      <circle cx="12" cy="12" r="3"></circle>
      </svg>学期设置</button><button
      className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-bold transition-transform"
      style={{ "backgroundColor": "var(--peach-soft)", "color": "var(--peach-deep)" }}><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="lucide lucide-share2 lucide-share-2 size-4" aria-hidden="true">
      <circle cx="18" cy="5" r="3"></circle>
      <circle cx="6" cy="12" r="3"></circle>
      <circle cx="18" cy="19" r="3"></circle>
      <line x1="8.59" x2="15.42" y1="13.51" y2="17.49"></line>
      <line x1="15.41" x2="8.59" y1="6.51" y2="10.49"></line>
      </svg>分享到论坛</button>
      </div>
      </div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3"
      style={{ "backgroundColor": "var(--mango-soft, #fff4d6)", "border": "0", "boxShadow": "0 2px 10px -4px rgba(16,24,40,.10)", "opacity": "1", "transform": "none" }}>
      <div className="flex items-start gap-2 text-[12px]" style={{ "color": "var(--mango-deep, #b8860b)" }}><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="lucide lucide-circle-alert mt-px size-4 shrink-0" aria-hidden="true">
      <circle cx="12" cy="12" r="10"></circle>
      <line x1="12" x2="12" y1="8" y2="12"></line>
      <line x1="12" x2="12.01" y1="16" y2="16"></line>
      </svg><span>还没有设置学期开学日期，课程暂时无法按真实日期展示。设置后即可看到每周对应的具体日期与上下课时间。</span></div><button
      className="inline-flex shrink-0 items-center gap-1 rounded-full px-3.5 py-1.5 text-[12px] font-bold transition-transform text-white v41-btn-grape"
      ><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="lucide lucide-settings size-3.5" aria-hidden="true">
      <path
      d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915">
      </path>
      <circle cx="12" cy="12" r="3"></circle>
      </svg>去设置学期</button>
      </div>
      <div className="mb-4">
      <div className="rounded-2xl p-5"
      style={{ "backgroundColor": "var(--card)", "border": "1.5px solid var(--line)", "opacity": "1", "transform": "none" }}>
      <div className="mb-3 flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-bold"
      style={{ "backgroundColor": "var(--mint-soft, #e8f7ef)", "color": "var(--mint-deep, #2d8a5f)" }}><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="lucide lucide-plus size-3.5 shrink-0" aria-hidden="true">
      <path d="M5 12h14"></path>
      <path d="M12 5v14"></path>
      </svg>点击课程可添加作业 / 日程；想改课程本身请开启右上角「编辑模式」</div>
      <div
      className="mb-2 flex items-center justify-center gap-1 text-[10px] font-semibold text-[var(--ink-faint)] md:hidden">
      ← 左右滑动查看完整课表 →</div>
      <div className="overflow-x-auto">
      <div className="min-w-[760px]">
      <div className="mb-2 grid gap-2"
      style={{ "gridTemplateColumns": "60px repeat(7, minmax(0px, 1fr))" }}>
      <div className="flex items-center justify-center rounded-full py-1.5 text-[10px] font-bold"
      style={{ "backgroundColor": "var(--cream-deep, #fef3c7)", "color": "var(--ink-soft)" }}>节次
      </div>
      <div className="rounded-full py-1.5 text-center text-[12px] font-bold"
      style={{ "backgroundColor": "var(--grape-soft)", "color": "var(--grape-deep)" }}>周一</div>
      <div className="rounded-full py-1.5 text-center text-[12px] font-bold"
      style={{ "backgroundColor": "var(--grape-soft)", "color": "var(--grape-deep)" }}>周二</div>
      <div className="rounded-full py-1.5 text-center text-[12px] font-bold"
      style={{ "backgroundColor": "var(--grape-soft)", "color": "var(--grape-deep)" }}>周三</div>
      <div className="rounded-full py-1.5 text-center text-[12px] font-bold"
      style={{ "backgroundColor": "var(--grape-soft)", "color": "var(--grape-deep)" }}>周四</div>
      <div className="rounded-full py-1.5 text-center text-[12px] font-bold"
      style={{ "backgroundColor": "var(--grape-soft)", "color": "var(--grape-deep)" }}>周五</div>
      <div className="rounded-full py-1.5 text-center text-[12px] font-bold"
      style={{ "backgroundColor": "var(--cream-deep, #fef3c7)", "color": "var(--ink-soft)" }}>周六
      </div>
      <div className="rounded-full py-1.5 text-center text-[12px] font-bold"
      style={{ "backgroundColor": "var(--cream-deep, #fef3c7)", "color": "var(--ink-soft)" }}>周日
      </div>
      </div>
      <div className="space-y-2">
      <div className="grid gap-2"
      style={{ "gridTemplateColumns": "60px repeat(7, minmax(0px, 1fr))" }}>
      <div className="flex flex-col items-center justify-center rounded-xl py-1"
      style={{ "backgroundColor": "var(--cream, #fefce8)", "border": "1.5px solid var(--line)" }}>
      <div className="text-[10px] font-extrabold" style={{ "color": "var(--ink)" }}>第1-2节</div>
      <div className="text-[9px]" style={{ "color": "var(--ink-faint)" }}>08:00</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <button title="Python应用开发（第1-2节 @本校区文一教217） · 点击添加作业/日程"
      aria-label="给 Python应用开发 添加作业或日程"
      className="group mb-1 block w-full min-w-0 overflow-hidden rounded-lg p-1.5 text-left transition-all last:mb-0"
      style={{ "backgroundColor": "var(--mango-soft, #fff4d6)" }}>
      <div className="flex min-w-0 items-start justify-between gap-1">
      <div className="min-w-0 flex-1 truncate text-[11px] font-extrabold"
      style={{ "color": "var(--mango-deep, #b8860b)" }}>Python应用开发</div><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24"
      viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="lucide lucide-plus size-2.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-70"
      aria-hidden="true" style={{ "color": "var(--mango-deep, #b8860b)" }}>
      <path d="M5 12h14"></path>
      <path d="M12 5v14"></path>
      </svg>
      </div>
      <div className="mt-0.5 truncate text-[9px] font-bold"
      style={{ "color": "var(--mango-deep, #b8860b)", "opacity": "0.8" }}>第1-2节</div>
      <div className="mt-0.5 truncate text-[9px]" style={{ "color": "var(--ink-soft)" }}>📍
      本校区文一教217</div>
      </button>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <button title="软件工程（第1-2节 @本校区文一教217） · 点击添加作业/日程" aria-label="给 软件工程 添加作业或日程"
      className="group mb-1 block w-full min-w-0 overflow-hidden rounded-lg p-1.5 text-left transition-all last:mb-0"
      style={{ "backgroundColor": "var(--mango-soft, #fff4d6)" }}>
      <div className="flex min-w-0 items-start justify-between gap-1">
      <div className="min-w-0 flex-1 truncate text-[11px] font-extrabold"
      style={{ "color": "var(--mango-deep, #b8860b)" }}>软件工程</div><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24"
      viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="lucide lucide-plus size-2.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-70"
      aria-hidden="true" style={{ "color": "var(--mango-deep, #b8860b)" }}>
      <path d="M5 12h14"></path>
      <path d="M12 5v14"></path>
      </svg>
      </div>
      <div className="mt-0.5 truncate text-[9px] font-bold"
      style={{ "color": "var(--mango-deep, #b8860b)", "opacity": "0.8" }}>第1-2节</div>
      <div className="mt-0.5 truncate text-[9px]" style={{ "color": "var(--ink-soft)" }}>📍
      本校区文一教217</div>
      </button>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <button title="Web应用开发框架（第1-2节 @本校区文一教203上机） · 点击添加作业/日程"
      aria-label="给 Web应用开发框架 添加作业或日程"
      className="group mb-1 block w-full min-w-0 overflow-hidden rounded-lg p-1.5 text-left transition-all last:mb-0"
      style={{ "backgroundColor": "var(--grape-soft)" }}>
      <div className="flex min-w-0 items-start justify-between gap-1">
      <div className="min-w-0 flex-1 truncate text-[11px] font-extrabold"
      style={{ "color": "var(--grape-deep)" }}>Web应用开发框架</div><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24"
      viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="lucide lucide-plus size-2.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-70"
      aria-hidden="true" style={{ "color": "var(--grape-deep)" }}>
      <path d="M5 12h14"></path>
      <path d="M12 5v14"></path>
      </svg>
      </div>
      <div className="mt-0.5 truncate text-[9px] font-bold"
      style={{ "color": "var(--grape-deep)", "opacity": "0.8" }}>第1-2节</div>
      <div className="mt-0.5 truncate text-[9px]" style={{ "color": "var(--ink-soft)" }}>📍
      本校区文一教203上机</div>
      </button>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      </div>
      <div className="grid gap-2"
      style={{ "gridTemplateColumns": "60px repeat(7, minmax(0px, 1fr))" }}>
      <div className="flex flex-col items-center justify-center rounded-xl py-1"
      style={{ "backgroundColor": "var(--cream, #fefce8)", "border": "1.5px solid var(--line)" }}>
      <div className="text-[10px] font-extrabold" style={{ "color": "var(--ink)" }}>第3-4节</div>
      <div className="text-[9px]" style={{ "color": "var(--ink-faint)" }}>10:00</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <button title="Web应用开发框架（第3-4节 @本校区文一教424） · 点击添加作业/日程"
      aria-label="给 Web应用开发框架 添加作业或日程"
      className="group mb-1 block w-full min-w-0 overflow-hidden rounded-lg p-1.5 text-left transition-all last:mb-0"
      style={{ "backgroundColor": "var(--grape-soft)" }}>
      <div className="flex min-w-0 items-start justify-between gap-1">
      <div className="min-w-0 flex-1 truncate text-[11px] font-extrabold"
      style={{ "color": "var(--grape-deep)" }}>Web应用开发框架</div><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24"
      viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="lucide lucide-plus size-2.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-70"
      aria-hidden="true" style={{ "color": "var(--grape-deep)" }}>
      <path d="M5 12h14"></path>
      <path d="M12 5v14"></path>
      </svg>
      </div>
      <div className="mt-0.5 truncate text-[9px] font-bold"
      style={{ "color": "var(--grape-deep)", "opacity": "0.8" }}>第3-4节</div>
      <div className="mt-0.5 truncate text-[9px]" style={{ "color": "var(--ink-soft)" }}>📍
      本校区文一教424</div>
      </button><button title="计算机网络（第3-4节 @本校区文一教515-1） · 点击添加作业/日程"
      aria-label="给 计算机网络 添加作业或日程"
      className="group mb-1 block w-full min-w-0 overflow-hidden rounded-lg p-1.5 text-left transition-all last:mb-0"
      style={{ "backgroundColor": "var(--sky-soft, #e0f2fe)" }}>
      <div className="flex min-w-0 items-start justify-between gap-1">
      <div className="min-w-0 flex-1 truncate text-[11px] font-extrabold"
      style={{ "color": "var(--sky-deep, #0369a1)" }}>计算机网络</div><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24"
      viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="lucide lucide-plus size-2.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-70"
      aria-hidden="true" style={{ "color": "var(--sky-deep, #0369a1)" }}>
      <path d="M5 12h14"></path>
      <path d="M12 5v14"></path>
      </svg>
      </div>
      <div className="mt-0.5 truncate text-[9px] font-bold"
      style={{ "color": "var(--sky-deep, #0369a1)", "opacity": "0.8" }}>第3-4节</div>
      <div className="mt-0.5 truncate text-[9px]" style={{ "color": "var(--ink-soft)" }}>📍
      本校区文一教515-1</div>
      </button><button title="软件工程（第3-4节 @本校区文一教202上机） · 点击添加作业/日程"
      aria-label="给 软件工程 添加作业或日程"
      className="group mb-1 block w-full min-w-0 overflow-hidden rounded-lg p-1.5 text-left transition-all last:mb-0"
      style={{ "backgroundColor": "var(--mango-soft, #fff4d6)" }}>
      <div className="flex min-w-0 items-start justify-between gap-1">
      <div className="min-w-0 flex-1 truncate text-[11px] font-extrabold"
      style={{ "color": "var(--mango-deep, #b8860b)" }}>软件工程</div><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24"
      viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="lucide lucide-plus size-2.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-70"
      aria-hidden="true" style={{ "color": "var(--mango-deep, #b8860b)" }}>
      <path d="M5 12h14"></path>
      <path d="M12 5v14"></path>
      </svg>
      </div>
      <div className="mt-0.5 truncate text-[9px] font-bold"
      style={{ "color": "var(--mango-deep, #b8860b)", "opacity": "0.8" }}>第3-4节</div>
      <div className="mt-0.5 truncate text-[9px]" style={{ "color": "var(--ink-soft)" }}>📍
      本校区文一教202上机</div>
      </button><button title="Python应用开发（第3-4节 @本校区文一教202上机） · 点击添加作业/日程"
      aria-label="给 Python应用开发 添加作业或日程"
      className="group mb-1 block w-full min-w-0 overflow-hidden rounded-lg p-1.5 text-left transition-all last:mb-0"
      style={{ "backgroundColor": "var(--mango-soft, #fff4d6)" }}>
      <div className="flex min-w-0 items-start justify-between gap-1">
      <div className="min-w-0 flex-1 truncate text-[11px] font-extrabold"
      style={{ "color": "var(--mango-deep, #b8860b)" }}>Python应用开发</div><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24"
      viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="lucide lucide-plus size-2.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-70"
      aria-hidden="true" style={{ "color": "var(--mango-deep, #b8860b)" }}>
      <path d="M5 12h14"></path>
      <path d="M12 5v14"></path>
      </svg>
      </div>
      <div className="mt-0.5 truncate text-[9px] font-bold"
      style={{ "color": "var(--mango-deep, #b8860b)", "opacity": "0.8" }}>第3-4节</div>
      <div className="mt-0.5 truncate text-[9px]" style={{ "color": "var(--ink-soft)" }}>📍
      本校区文一教202上机</div>
      </button>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      </div>
      <div className="grid gap-2"
      style={{ "gridTemplateColumns": "60px repeat(7, minmax(0px, 1fr))" }}>
      <div className="flex flex-col items-center justify-center rounded-xl py-1"
      style={{ "backgroundColor": "var(--cream, #fefce8)", "border": "1.5px solid var(--line)" }}>
      <div className="text-[10px] font-extrabold" style={{ "color": "var(--ink)" }}>第5-6节</div>
      <div className="text-[9px]" style={{ "color": "var(--ink-faint)" }}>13:00</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      </div>
      <div className="grid gap-2"
      style={{ "gridTemplateColumns": "60px repeat(7, minmax(0px, 1fr))" }}>
      <div className="flex flex-col items-center justify-center rounded-xl py-1"
      style={{ "backgroundColor": "var(--cream, #fefce8)", "border": "1.5px solid var(--line)" }}>
      <div className="text-[10px] font-extrabold" style={{ "color": "var(--ink)" }}>第7-8节</div>
      <div className="text-[9px]" style={{ "color": "var(--ink-faint)" }}>15:00</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      </div>
      <div className="grid gap-2"
      style={{ "gridTemplateColumns": "60px repeat(7, minmax(0px, 1fr))" }}>
      <div className="flex flex-col items-center justify-center rounded-xl py-1"
      style={{ "backgroundColor": "var(--cream, #fefce8)", "border": "1.5px solid var(--line)" }}>
      <div className="text-[10px] font-extrabold" style={{ "color": "var(--ink)" }}>第9-10节</div>
      <div className="text-[9px]" style={{ "color": "var(--ink-faint)" }}>18:00</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      </div>
      <div className="grid gap-2"
      style={{ "gridTemplateColumns": "60px repeat(7, minmax(0px, 1fr))" }}>
      <div className="flex flex-col items-center justify-center rounded-xl py-1"
      style={{ "backgroundColor": "var(--cream, #fefce8)", "border": "1.5px solid var(--line)" }}>
      <div className="text-[10px] font-extrabold" style={{ "color": "var(--ink)" }}>第11-12节</div>
      <div className="text-[9px]" style={{ "color": "var(--ink-faint)" }}>20:00</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      <div className="min-w-0 rounded-xl p-1 transition-all"
      style={{ "minHeight": "56px", "border": "1.5px dashed var(--line)" }}>
      <div className="flex h-full min-h-[48px] items-center justify-center text-[9px]"
      style={{ "color": "var(--ink-faint)" }}>—</div>
      </div>
      </div>
      </div>
      <div className="mt-3 flex justify-center"><button
      className="flex items-center gap-1 rounded-full px-4 py-2 text-[12px] font-bold transition-all"
      style={{ "backgroundColor": "var(--grape-soft)", "color": "var(--grape-deep)" }}><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
      strokeLinejoin="round" className="lucide lucide-plus size-4" aria-hidden="true">
      <path d="M5 12h14"></path>
      <path d="M12 5v14"></path>
      </svg>添加课程</button></div>
      </div>
      </div>
      </div>
      </div>
      <div className="mb-3">
      <div className="rounded-2xl p-4" style={{ "backgroundColor": "var(--card)", "border": "0", "boxShadow": "0 2px 10px -4px rgba(16,24,40,.12)" }}>
      <div className="mb-3 flex gap-2"><button
      className="flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[12px] font-bold transition-all text-white v41-btn-grape"
      ><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
      strokeLinejoin="round" className="lucide lucide-sparkles size-3.5" aria-hidden="true">
      <path
      d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z">
      </path>
      <path d="M20 2v4"></path>
      <path d="M22 4h-4"></path>
      <circle cx="4" cy="20" r="2"></circle>
      </svg>AI 一句话生成</button><button
      className="flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[12px] font-bold transition-all v41-btn-clay-ghost"
      ><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
      strokeLinejoin="round" className="lucide lucide-plus size-3.5" aria-hidden="true">
      <path d="M5 12h14"></path>
      <path d="M12 5v14"></path>
      </svg>手动添加</button></div>
      <div>
      <p className="mb-2 text-[12px] text-ink-faint">把老师的要求或作业描述粘贴进来，AI 自动拆解成待办事项</p>
      <div className="flex gap-2"><input placeholder="如：明天交高数第三章习题，周五前复习完英语 Unit3 单词"
      className="h-11 flex-1 rounded-full bg-transparent px-4 text-sm outline-none" value=""
      style={{ "border": "1.5px solid var(--line)", "color": "var(--ink)" }}/><button disabled
      className="inline-flex h-11 items-center gap-1.5 rounded-full px-5 text-[13px] font-bold text-white transition-transform disabled:opacity-50 v41-btn-grape"
      ><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
      strokeLinejoin="round" className="lucide lucide-send size-4" aria-hidden="true">
      <path
      d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z">
      </path>
      <path d="m21.854 2.147-10.94 10.939"></path>
      </svg>生成</button></div>
      </div>
      </div>
      </div>
      <div>
      <div className="mb-3 flex items-center justify-between">
      <h2 className="font-display text-lg font-extrabold text-ink">今日待办</h2>
      </div>
      <div className="rounded-2xl p-8 text-center"
      style={{ "backgroundColor": "var(--card)", "border": "1.5px solid var(--line)" }}><svg
      xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="lucide lucide-circle mx-auto mb-2 size-8 text-ink-faint" aria-hidden="true">
      <circle cx="12" cy="12" r="10"></circle>
      </svg>
      <p className="text-[13px] text-ink-faint">今日还没有待办</p>
      <p className="mt-1 text-[11px] text-ink-faint">用上面 AI 生成或手动添加试试</p>
      </div>
      </div>
      </div>
      </main>
  )
}
