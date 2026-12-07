/* 由 scripts/port-wenguo.mjs 从 wenguo/html/privacy.html 转换而来，请勿手改结构 */
import { useReveal } from "../../lib/useReveal"

export function PrivacyPage() {
  const contentRef = useReveal()
  return (
<>
      <div className="min-h-screen bg-[var(--paper)] px-4 py-8 md:px-8 md:py-12">
      <div ref={contentRef} className="mx-auto max-w-3xl" style={{ "opacity": "1", "transform": "none" }}>
      <div className="mb-8 flex items-center gap-3">
      <div className="flex size-12 items-center justify-center rounded-2xl"
      style={{ "background": "var(--grape-soft)", "border": "2px solid var(--ink)", "boxShadow": "3px 3px 0 var(--ink)" }}>
      <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      className="lucide lucide-shield-check size-6" aria-hidden="true" style={{ "color": "var(--grape-deep)" }}>
      <path
      d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z">
      </path>
      <path d="m9 12 2 2 4-4"></path>
      </svg>
      </div>
      <div>
      <h1 className="text-[24px] font-extrabold" style={{ "color": "var(--ink)" }}>隐私政策</h1>
      <p className="text-[13px]" style={{ "color": "var(--ink-soft)" }}>最后更新：2026年7月30日</p>
      </div>
      </div>
      <div className="space-y-6 rounded-2xl border-2 bg-[var(--paper)] p-6 md:p-8"
      style={{ "borderColor": "var(--line)", "boxShadow": "4px 4px 0 var(--grape-soft)" }}>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>一、引言</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>
      二进制书房（以下简称“本平台”）深知个人信息对你我的重要性，本政策依据《中华人民共和国个人信息保护法》《中华人民共和国网络安全法》等法律法规制定，说明我们如何收集、存储、使用、共享和保护你的个人信息。请你仔细阅读本政策，了解我们如何处理你的个人信息。
      </p>
      </section>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>二、我们收集的信息</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>1.
      注册信息：邮箱地址（用于账号注册、登录、验证码验证）、昵称（用于平台展示）。<br/>2. 学校信息：通过教育邮箱域名自动识别并绑定你的学校名称，用于同校排行榜和资料共享功能。<br/>3.
      头像：你主动上传的头像图片（可选，不上传则使用默认头像）。<br/>4. 学习数据：你上传的学习资料、AI 解析生成的题目、做题记录、错题本内容。<br/>5.
      社区内容：你发布的帖子、评论、点赞记录。<br/>6. 设备信息：浏览器类型、操作系统等基本环境信息，用于服务优化。<br/>7. 日志信息：访问时间、访问页面、操作行为等埋点数据，用于产品改进。
      </p>
      </section>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>三、我们如何使用信息</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>1. 提供账号注册、登录、身份验证服务。<br/>2. 提供
      AI 题目解析、错题管理、做题练习等核心功能。<br/>3. 提供社区互动（发帖、评论、点赞）和学习小组功能。<br/>4. 提供同校排行榜、资料共享等学校相关功能。<br/>5.
      通过邮件发送验证码、系统通知、学习提醒。<br/>6. 进行内容审核，防止违规内容传播。<br/>7. 分析使用数据，优化产品体验和功能迭代。<br/>8. 保障账号与平台安全，防范欺诈和违规行为。
      </p>
      </section>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>四、信息存储与保护</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>1.
      存储地点：你的个人信息存储在位于中华人民共和国境内的服务器上。<br/>2.
      存储期限：在实现本政策所述处理目的所必需的最短期限内保留你的个人信息；账号注销后，个人信息将被匿名化处理，做题记录、帖子等匿名数据为统计分析目的保留。<br/>3. 安全措施：我们采取
      HTTPS 加密传输、密码 bcrypt 哈希存储、数据库访问权限控制、定期备份等技术和管理措施保护你的信息安全。<br/>4. 数据备份：数据库每日凌晨自动备份，保留 14
      天后自动清理。<br/>5. 尽管我们努力保护你的信息，但互联网传输并非绝对安全，如发生安全事件我们将依法及时通知你。</p>
      </section>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>五、信息共享与披露</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>
      我们不会向第三方出售你的个人信息。仅在以下情形下可能共享或披露：<br/>1. 获得你的明确同意。<br/>2. 与授权合作伙伴共享：如使用火山方舟 AI
      服务进行题目解析（仅传输必要内容，不涉及个人身份信息）。<br/>3. 法律法规要求：根据司法机关、行政机关要求依法提供。<br/>4.
      为维护平台合法权益：处理违规行为、侵权投诉、安全事件等。<br/>5. 学校信息（名称）在同校排行榜和资料共享场景下对同校用户可见，其他个人信息不向其他用户公开。</p>
      </section>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>六、你的权利</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>依据《个人信息保护法》，你享有以下权利：<br/>1.
      知情权与决定权：有权了解我们如何处理你的个人信息，并有权限制或拒绝。<br/>2. 查阅与复制权：有权查阅、复制你的个人信息，可通过设置页或联系管理员获取。<br/>3.
      更正与补充权：有权更正、补充不准确或不完整的个人信息（如昵称、头像）。<br/>4. 删除权：有权请求删除你的个人信息。注销账号后，我们将对个人信息进行匿名化处理。<br/>5.
      账号注销权：你可在“设置”页随时注销账号，注销后账号将无法登录，个人信息将被匿名化。<br/>6. 撤回同意权：你可随时通过停止使用相关功能或注销账号撤回此前给予的同意。<br/>7.
      投诉举报权：如认为我们处理个人信息的行为侵犯你的合法权益，可通过举报功能或邮件投诉，也可向网信办等监管部门举报。</p>
      </section>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>七、Cookie 与同类技术</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>本平台使用 localStorage
      存储登录令牌（JWT）和用户基本信息，用于维持登录状态。这些数据存储在你的本地设备上，不会主动上传。你可随时通过浏览器清除本地存储数据（将退出登录）。</p>
      </section>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>八、未成年人保护</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>1. 本平台主要面向高校学生，若你是未满 18
      周岁的未成年人，请在监护人陪同下阅读本政策并使用本平台。<br/>2. 我们不会主动收集未成年人个人信息，如发现未经监护人同意收集了未成年人个人信息，将依法及时删除。<br/>3.
      监护人发现未成年人未经同意使用本平台的，可联系我们删除相关信息。</p>
      </section>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>九、政策更新</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>
      本政策可能根据法律法规或业务调整进行更新。重大变更时，我们将在平台显著位置或通过邮件通知你。继续使用本平台即视为同意更新后的政策。</p>
      </section>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>十、联系我们</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>
      如你对本政策有任何疑问、建议或投诉，可通过以下方式联系我们：<br/>- 平台地址：https://wenguo.shawu.chat<br/>-
      举报功能：在帖子或错题详情页点击“举报”按钮<br/>我们将在收到你的反馈后尽快处理并回复。</p>
      </section>
      </div>
      <div className="mt-6 flex items-center justify-center gap-4"><a
      className="rounded-full border-2 px-5 py-2 text-[13px] font-bold transition-all hover:-translate-y-0.5"
      style={{ "border": "0", "backgroundColor": "var(--paper)", "color": "var(--ink)", "boxShadow": "3px 3px 0 var(--ink)" }}
      href="/terms">查看用户协议</a><button className="text-[13px] font-bold"
      style={{ "color": "var(--grape-deep)" }}>返回</button></div>
      <p className="mt-6 text-center text-[12px]"
      style={{ "color": "var(--ink-faint, #6B7280)" }}><a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">鲁ICP备2026075431号-1</a></p>
      </div>
      </div>
      </>
  )
}
