import { useLayoutEffect, useState } from 'react'

/** 不参与渐显的区块（显式声明的除外） */
const SKIP = '[data-reveal="off"]'

/** 容器不整块渐显，改成按里面的条目逐个渐显：透明列表 + 统计卡一行 */
const SPLIT = '.bh-lib-list, .bh-mis-list, .v3-stats, .bh-rec-stats, [data-reveal="split"]'
const TARGET = `${SPLIT}, [data-reveal="item"]`

function rowsOf(list: Element): HTMLElement[] {
  return Array.from(list.children).filter((el): el is HTMLElement => el instanceof HTMLElement)
}

/**
 * 内容滚动渐显。
 *
 * 用法：拿到 ref 挂在页面内容容器上，容器里的「区块」逐块淡入上浮：
 * - 直接子元素算一个区块
 * - data-reveal="item" 将嵌套元素整块渐显
 * - .bh-lib-list / .bh-mis-list 这类透明列表容器拆开，按行逐个渐显（长列表滚动时才出现）
 * - .v3-stats / .bh-rec-stats 拆开，四张统计卡各算一块，按视觉顺序错峰渐显
 * - 偏好减弱动效 / 不支持 IntersectionObserver 时整体不接管，内容直接可见
 */
export function useReveal<T extends HTMLElement = HTMLDivElement>() {
  const [root, ref] = useState<T | null>(null)

  useLayoutEffect(() => {
    if (!root) return
    if (typeof IntersectionObserver === 'undefined') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const container = root

    // 关掉范围内页面原有的入场动画，避免和渐显抢同一套 opacity / transform
    root.classList.add('bh-reveal-scope')

    const items = new Set<HTMLElement>()

    const io = new IntersectionObserver(
      (entries) => {
        // 同一批入场的元素按视觉顺序错峰，滚动时通常只有一两块
        const incoming = entries
          .filter((entry) => entry.isIntersecting)
          .sort(
            (a, b) =>
              a.boundingClientRect.top - b.boundingClientRect.top ||
              a.boundingClientRect.left - b.boundingClientRect.left,
          )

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

    function observeBlocks() {
      for (const el of items) {
        if (container.contains(el)) continue
        io.unobserve(el)
        items.delete(el)
      }
      for (const el of rowsOf(container)) {
        if (el.matches(SKIP)) continue
        const targets = el.matches(TARGET) ? [el] : [...el.querySelectorAll<HTMLElement>(TARGET)]
        const blocks = targets.length ? targets.flatMap((target) => target.matches(SPLIT) ? rowsOf(target) : [target]) : [el]
        for (const block of blocks) {
          if (items.has(block) || block.closest(SKIP)) continue
          items.add(block)
          block.classList.add('bh-reveal')
          io.observe(block)
        }
      }
    }
    observeBlocks()
    const changes = new MutationObserver(observeBlocks)
    changes.observe(root, { childList: true, subtree: true })

    return () => {
      io.disconnect()
      changes.disconnect()
      for (const el of items) {
        el.classList.remove('bh-reveal', 'is-in')
        el.style.removeProperty('--bh-delay')
      }
      root.classList.remove('bh-reveal-scope')
    }
  }, [root])

  return ref
}
