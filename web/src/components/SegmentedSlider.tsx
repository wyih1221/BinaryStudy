import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from 'react'
import './SegmentedSlider.css'

const selectedButton = ':scope > button:is([aria-pressed="true"], [aria-selected="true"])'

type SegmentedSliderProps = ComponentPropsWithoutRef<'div'> & {
  variant?: 'gray' | 'indigo'
}

export function SegmentedSlider({
  variant = 'gray',
  className,
  children,
  ...props
}: SegmentedSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const pillRef = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const track = trackRef.current
    const pill = pillRef.current
    if (!track || !pill) return

    const align = (instant: boolean) => {
      const active = track.querySelector<HTMLButtonElement>(selectedButton)
      if (!active?.offsetWidth) {
        pill.hidden = true
        return
      }

      const transform = `translateX(${active.offsetLeft}px)`
      const width = `${active.offsetWidth}px`
      const top = `${active.offsetTop}px`
      const height = `${active.offsetHeight}px`
      if (!pill.hidden && pill.style.transform === transform && pill.style.width === width
        && pill.style.top === top && pill.style.height === height) return

      const snap = instant || pill.hidden
      if (snap) pill.style.transition = 'none'
      pill.style.transform = transform
      pill.style.width = width
      pill.style.top = top
      pill.style.height = height
      pill.hidden = false
      if (snap) {
        void pill.offsetWidth
        pill.style.removeProperty('transition')
      }
    }

    align(false)
    const observer = new ResizeObserver(() => align(true))
    observer.observe(track)
    track.querySelectorAll(':scope > button').forEach(button => observer.observe(button))
    return () => observer.disconnect()
  })

  return (
    <div {...props} ref={trackRef} className={className ? `seg-track ${className}` : 'seg-track'} data-variant={variant}>
      <span ref={pillRef} className="seg-pill" aria-hidden="true" hidden />
      {children}
    </div>
  )
}
