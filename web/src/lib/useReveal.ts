import { useLayoutEffect, useRef } from 'react'

/** 统计卡：自带旧的入场动画，既不参与滚动渐显，也不再播放动画 */
const SKIP = '.v3-stats, .bh-rec-stats, .v3-stat, [data-reveal="off"]'

/** 透明的列表容器：不整块渐显，改成逐行渐显 */
const LIST = '.bh-lib-list, .bh-mis-list'

function rowsOf(list: Element): HTMLElement[] {
  return Array.from(list.children).filter((el): el is HTMLElement => el instanceof HTMLElement)
}

/**
 * 内容滚动渐显。
 *
 * 用法：拿到 ref 挂在页面内容容器上，容器里的「区块」逐块淡入上浮：
 * - 直接子元素算一个区块
 * - .bh-lib-list / .bh-mis-list 这类透明列表容器拆开，按行逐个渐显（长列表滚动时才出现）
 * - 统计卡（.v3-stats / .bh-rec-stats / .v3-stat）跳过，本体也不播放动画
 * - 偏好减弱动效 / 不支持 IntersectionObserver 时整体不接管，内容直接可见
 */
export function useReveal<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T | null>(null)

  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    if (typeof IntersectionObserver === 'undefined') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    // 关掉范围内页面原有的入场动画，避免和渐显抢同一套 opacity / transform
    root.classList.add('bh-reveal-scope')

    const items: HTMLElement[] = []
    for (const el of Array.from(root.children)) {
      if (!(el instanceof HTMLElement) || el.matches(SKIP)) continue

      // 透明列表容器（或包着列表的一层）不整块淡入，交给里面的行逐个渐显
      const lists = el.matches(LIST) ? [el] : Array.from(el.querySelectorAll(LIST))
      if (lists.length) {
        for (const list of lists) items.push(...rowsOf(list))
        continue
      }

      items.push(el)
    }
    if (!items.length) return

    for (const el of items) el.classList.add('bh-reveal')

    const io = new IntersectionObserver(
      (entries) => {
        // 同一批入场的元素按视觉顺序错峰，滚动时通常只有一两块
        const incoming = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)

        incoming.forEach((entry, i) => {
          const el = entry.target as HTMLElement
          el.style.setProperty('--bh-delay', `${Math.min(i, 8) * 45}ms`)
          el.classList.add('is-in')
          io.unobserve(el)
        })
      },
      // 元素越过视口底部 6% 才亮，避免刚露一条边就开始动
      { rootMargin: '0px 0px -6% 0px', threshold: 0 },
    )

    for (const el of items) io.observe(el)

    return () => {
      io.disconnect()
      for (const el of items) {
        el.classList.remove('bh-reveal', 'is-in')
        el.style.removeProperty('--bh-delay')
      }
      root.classList.remove('bh-reveal-scope')
    }
  }, [])

  return ref
}
