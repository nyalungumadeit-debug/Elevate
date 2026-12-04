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
    <aside className="nexaflow-sidebar">
      <h2 className="nexaflow-logo">
        NexaFlow <span>AI</span>
      </h2>

      <p className="nexaflow-menu-label">MAIN MENU</p>

      <nav className="nexaflow-navigation">
        {navigation.map((item) => {
          const selected = active === item.href

          return (
            <Link
              key={item.href}
              href={item.href}
              className={`nexaflow-nav-link ${selected ? 'active' : ''}`}
            >
              {item.label}
            </Link>
          )
        })}
      </nav>

      <style jsx global>{`
        .nexaflow-sidebar {
          width: 240px;
          flex: 0 0 240px;
          box-sizing: border-box;
          background: #0d1525;
          border-right: 1px solid #1d293d;
          padding: 30px 20px;
          min-height: 100vh;
          align-self: stretch;
        }

        .nexaflow-logo {
          font-size: 23px;
          margin: 0 0 50px;
          color: #fff;
        }

        .nexaflow-logo span {
          color: #3985ff;
        }

        .nexaflow-menu-label {
          color: #71819b;
          font-size: 11px;
          letter-spacing: 1.5px;
          margin-bottom: 15px;
        }

        .nexaflow-navigation {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .nexaflow-sidebar .nexaflow-nav-link {
          display: block;
          box-sizing: border-box;
          color: #c0cce0;
          background: #111d31;
          text-decoration: none;
          padding: 14px 13px;
          border: 1px solid #30476a;
          border-radius: 8px;
          font-size: 18px;
          font-weight: 500;
          transition: background 0.2s, border-color 0.2s;
        }

        .nexaflow-sidebar .nexaflow-nav-link:hover {
          color: #fff;
          background: #1a2b46;
          border-color: #3985ff;
        }

        .nexaflow-sidebar .nexaflow-nav-link.active {
          color: #fff;
          background: #1d3760;
          border: 1px solid #3985ff;
          font-weight: 600;
        }

        @media (max-width: 700px) {
          .nexaflow-sidebar {
            width: 100%;
            flex: 0 0 auto;
            min-height: auto;
            padding: 14px;
            border-right: none;
            border-bottom: 1px solid #1d293d;
          }

          .nexaflow-logo {
            font-size: 20px;
            margin: 0 0 12px;
          }

          .nexaflow-menu-label {
            margin: 0 0 8px;
          }

          .nexaflow-navigation {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 7px;
          }

          .nexaflow-sidebar .nexaflow-nav-link {
            padding: 11px 8px;
            text-align: center;
            font-size: 14px;
            white-space: normal;
          }
        }
      `}</style>
    </aside>
  )
}