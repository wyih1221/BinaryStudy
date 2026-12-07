/* 由 scripts/port-wenguo.mjs 从 wenguo/html/terms.html 转换而来，请勿手改结构 */
import { useReveal } from "../../lib/useReveal"

export function TermsPage() {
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
      <h1 className="text-[24px] font-extrabold" style={{ "color": "var(--ink)" }}>用户协议</h1>
      <p className="text-[13px]" style={{ "color": "var(--ink-soft)" }}>最后更新：2026年7月30日</p>
      </div>
      </div>
      <div className="space-y-6 rounded-2xl border-2 bg-[var(--paper)] p-6 md:p-8"
      style={{ "borderColor": "var(--line)", "boxShadow": "4px 4px 0 var(--grape-soft)" }}>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>一、服务说明</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>
      二进制书房（wenguo.shawu.chat）是一个智能刷题学习工具平台，提供错题管理、AI题目解析、学习社区等服务。本平台定位为学习辅助工具，非教育培训机构，不提供授课、培训等教育服务。
      </p>
      </section>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>二、用户注册与账号安全</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>1.
      用户注册时需提供有效邮箱地址，通过验证码验证后方可创建账号。<br/>2. 用户应妥善保管账号密码，因账号密码泄露造成的损失由用户自行承担。<br/>3.
      用户注册即表示同意本协议及《隐私政策》。<br/>4. 用户有权随时注销账号，注销后个人信息将被匿名化处理。</p>
      </section>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>三、用户行为规范</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>用户在使用本平台时，不得发布以下内容：<br/>1.
      违反宪法和法律法规的内容；<br/>2. 危害国家安全、泄露国家秘密的内容；<br/>3. 侵犯他人知识产权、肖像权、隐私权等合法权益的内容；<br/>4.
      含有淫秽、色情、暴力、恐怖内容；<br/>5. 含有侮辱、诽谤、恐吓他人的内容；<br/>6. 垃圾广告、营销推广信息；<br/>7.
      其他违反公序良俗或本平台规则的内容。<br/><br/>平台有权对违规内容进行删除、屏蔽处理，并对违规用户进行警告、禁言或封号。</p>
      </section>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>四、知识产权</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>1.
      平台界面设计、logo、品牌名称等知识产权归平台所有。<br/>2.
      用户上传的学习资料，用户保证拥有合法使用权或该资料属于公开领域。上传即表示用户授予平台非独家的、免费的许可，用于AI解析生成题目和平台内展示。<br/>3.
      平台题库中的种子题目部分由公开资源整理，如有侵犯版权的情况，请通过举报功能投诉，平台将在收到通知后及时处理。<br/>4.
      AI生成的题目解析内容由人工智能模型产生，可能存在不准确之处，平台不对AI生成内容的准确性承担担保责任。<br/>5.
      任何单位或个人认为平台内容侵犯其知识产权的，可通过举报功能或邮件向平台投诉，平台将依法及时处理。</p>
      </section>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>五、免责声明</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>1.
      平台提供的AI解析、答案推荐等功能仅供参考，不保证100%准确。<br/>2. 因网络故障、系统维护等原因导致服务中断，平台不承担责任。<br/>3.
      平台不对用户上传内容的真实性、合法性负责，但会依法配合处理侵权投诉。<br/>4. 平台不对第三方链接的内容负责。</p>
      </section>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>六、服务变更与终止</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>1.
      平台有权根据运营需要调整服务内容，调整前将提前公告。<br/>2. 用户违反本协议的，平台有权限制或终止提供服务。<br/>3. 用户可随时注销账号终止使用平台服务。</p>
      </section>
      <section>
      <h2 className="mb-2 text-[17px] font-extrabold" style={{ "color": "var(--ink)" }}>七、争议解决</h2>
      <p className="text-[14px] leading-relaxed" style={{ "color": "var(--ink-soft)" }}>
      本协议适用中华人民共和国法律。因使用本平台产生的争议，双方应友好协商解决；协商不成的，任何一方均可向平台所在地有管辖权的人民法院提起诉讼。</p>
      </section>
      </div>
      <div className="mt-6 flex items-center justify-center gap-4"><a
      className="rounded-full border-2 px-5 py-2 text-[13px] font-bold transition-all hover:-translate-y-0.5"
      style={{ "border": "0", "backgroundColor": "var(--paper)", "color": "var(--ink)", "boxShadow": "3px 3px 0 var(--ink)" }}
      href="/privacy">查看隐私政策</a><button className="text-[13px] font-bold"
      style={{ "color": "var(--grape-deep)" }}>返回</button></div>
      <p className="mt-6 text-center text-[12px]"
      style={{ "color": "var(--ink-faint, #6B7280)" }}><a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">鲁ICP备2026075431号-1</a></p>
      </div>
      </div>
      </>
  )
}
