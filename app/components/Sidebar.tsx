'use client'

import Link from 'next/link'

const navigation = [
  { label: 'Dashboard', href: '/' },
  { label: 'Lead Management', href: '/leads' },
  { label: 'Conversations', href: '/conversations' },
  { label: 'Appointments', href: '/appointments' },
  { label: 'Sales Management', href: '/sales' },
  { label: 'Follow-ups', href: '/follow-ups' },
]

export default function Sidebar({ active }: { active: string }) {
  return (
    <aside style={{
      width: '240px',
      flexShrink: 0,
      background: '#0d1525',
      borderRight: '1px solid #1d293d',
      padding: '30px 20px',
      boxSizing: 'border-box',
      minHeight: '100vh',
    }}>
      <h2 style={{ fontSize: '23px', margin: '0 0 50px', color: '#ffffff' }}>
        NexaFlow <span style={{ color: '#3985ff' }}>AI</span>
      </h2>

      <p style={{
        color: '#71819b',
        fontSize: '11px',
        letterSpacing: '1.5px',
        marginBottom: '15px',
      }}>
        MAIN MENU
      </p>

      {navigation.map(item => {
        const selected = active === item.href

        return (
          <Link
            key={item.href}
            href={item.href}
            style={{
              display: 'block',
              color: selected ? '#ffffff' : '#aab6c9',
              background: selected ? '#1d3760' : 'transparent',
              textDecoration: 'none',
              padding: '13px',
              borderRadius: '8px',
              marginBottom: '8px',
            }}
          >
            {item.label}
          </Link>
        )
      })}
    </aside>
  )
}
