import Link from 'next/link'
import InstructorTopNav, { type Breadcrumb } from '@/components/ui/InstructorTopNav'
import ResizableSidebar from '@/components/ui/ResizableSidebar'
import type { HardwareViewer } from '@/lib/hardware-access'

export type HardwareSection = 'devices' | 'students' | 'attention' | 'waitlist' | 'class-shipments' | 'tracking-numbers' | 'checkin' | 'receive' | 'guide'

const SECTIONS: { key: HardwareSection; label: string; href: string; manageOnly?: boolean }[] = [
  { key: 'devices', label: 'Devices', href: '/instructor/hardware' },
  { key: 'students', label: 'Students', href: '/instructor/hardware?tab=students' },
  { key: 'attention', label: 'Needs attention', href: '/instructor/hardware?tab=attention' },
  { key: 'waitlist', label: 'Waitlist', href: '/instructor/hardware?tab=waitlist', manageOnly: true },
  { key: 'class-shipments', label: 'Class shipments', href: '/instructor/hardware/class-shipments', manageOnly: true },
  { key: 'tracking-numbers', label: 'Tracking numbers', href: '/instructor/hardware/tracking-numbers', manageOnly: true },
  { key: 'checkin', label: 'Check-in', href: '/instructor/hardware/check-in', manageOnly: true },
  { key: 'receive', label: 'Mark received', href: '/instructor/hardware/receive' },
  { key: 'guide', label: 'How do I…?', href: '/instructor/hardware/guide' },
]

/**
 * Shared chrome for the Hardware Tracker pages. A standalone area reached from the
 * /instructor dashboard (like Partners), so no course or Global Templates sidebar; instead
 * every page has its own Hardware sidebar (the LMS's resizable one). That sidebar has no
 * open/close button on phones, so there the sections are a scrolling row under the top bar.
 */
export default function HardwareShell({
  viewer,
  breadcrumbs,
  active,
  children,
}: {
  viewer: HardwareViewer
  breadcrumbs?: Breadcrumb[]
  /** Which section this page belongs to (highlighted in the menu). */
  active?: HardwareSection
  children: React.ReactNode
}) {
  const sections = SECTIONS.filter(s => viewer.canManage || !s.manageOnly)
  return (
    <div className="min-h-screen bg-background">
      <InstructorTopNav name={viewer.name} role={viewer.role} isTa={!viewer.canManage} breadcrumbs={breadcrumbs} />
      <nav aria-label="Hardware" className="border-b border-border bg-surface sm:hidden print:hidden">
        <div className="px-4 flex gap-1 overflow-x-auto">
          {sections.map(s => (
            <Link
              key={s.key}
              href={s.href}
              aria-current={active === s.key ? 'page' : undefined}
              className={`whitespace-nowrap px-3 py-3 text-sm font-semibold border-b-2 -mb-px ${
                active === s.key ? 'border-teal-primary text-teal-primary' : 'border-transparent text-muted-text hover:text-dark-text'
              }`}
            >
              {s.label}
            </Link>
          ))}
        </div>
      </nav>
      <div className="flex">
        <div className="hidden sm:block shrink-0 print:hidden">
          <ResizableSidebar>
            <nav aria-label="Hardware">
              <p className="px-3 pb-2 text-xs font-bold text-muted-text uppercase tracking-widest">Hardware</p>
              <ul className="flex flex-col gap-0.5">
                {sections.map(s => (
                  <li key={s.key}>
                    <Link
                      href={s.href}
                      aria-current={active === s.key ? 'page' : undefined}
                      className={`block px-3 py-2 rounded-lg text-sm font-medium transition-colors truncate ${
                        active === s.key ? 'bg-teal-light text-teal-primary' : 'text-muted-text hover:text-dark-text hover:bg-border/20'
                      }`}
                    >
                      {s.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </ResizableSidebar>
        </div>
        <div className="flex-1 min-w-0">
          <main id="main-content" tabIndex={-1} className="max-w-5xl mx-auto px-4 sm:px-8 py-10 focus:outline-none">
            {children}
          </main>
        </div>
      </div>
    </div>
  )
}
