import { learningNav, toolNav } from './navData'

export const sidebarAvatar = '/images/avatar.jpg'

export function NavigationIcon({ icon, active = false, title = false }: {
  icon: string
  active?: boolean
  title?: boolean
}) {
  const className = title ? 'size-6 shrink-0' : icon.match(/class="([^"]*)"/)?.[1] ?? 'size-[18px] shrink-0'
  const inner = icon.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={active ? 2.5 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={title ? { color: 'var(--grape)' } : undefined}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: inner }}
    />
  )
}

const iconsByRoute = new Map([...learningNav, ...toolNav].map(({ href, icon }) => [href, icon]))

export function PageTitleIcon({ route }: { route: string }) {
  if (route === '/settings') {
    return <img src={sidebarAvatar} width={24} height={24} className="size-6 shrink-0 rounded-full" style={{ objectFit: 'cover' }} alt="" />
  }

  const icon = iconsByRoute.get(route)
  return icon ? <NavigationIcon icon={icon} title /> : null
}
