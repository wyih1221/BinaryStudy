import { learningNav, toolNav } from './navData'

export const sidebarAvatar = '/images/avatar.jpg'
export const settingsIcon = '<svg class="size-3.5 shrink-0"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.1a2 2 0 0 1-1-1.72v-.51a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></svg>'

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
iconsByRoute.set('/settings', settingsIcon)

export function PageTitleIcon({ route }: { route: string }) {
  if (route === '/profile') {
    return <img src={sidebarAvatar} width={24} height={24} className="size-6 shrink-0 rounded-full" style={{ objectFit: 'cover' }} alt="" />
  }

  const icon = iconsByRoute.get(route)
  return icon ? <NavigationIcon icon={icon} title /> : null
}
