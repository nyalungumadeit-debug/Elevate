'use client'

import Link from 'next/link'
import { supabase } from '../supabase'
import { useBusiness } from './BusinessContextProvider'

const navigation = [
  { label: 'Dashboard', href: '/' },
  { label: 'Lead Management', href: '/leads' },
  { label: 'Conversations', href: '/conversations' },
  { label: 'Appointments', href: '/appointments' },
  { label: 'Sales Management', href: '/sales' },
  { label: 'Expenses', href: '/expenses' },
  { label: 'Revenue Dashboard', href: '/revenue' },
  { label: 'Follow-ups', href: '/follow-ups' },
]

export default function Sidebar({ active }: { active: string }) {
  const {
    businesses,
    selectedBusinessId,
    setSelectedBusinessId,
    loading,
    error,
  } = useBusiness()

  const businessNameCounts = businesses.reduce<Record<string, number>>(
    (counts, business) => {
      counts[business.name] = (counts[business.name] || 0) + 1
      return counts
    },
    {}
  )

  const handleSignOut = async () => {
    const { error } = await supabase.auth.signOut()

    if (error) {
      console.error('Sign out error:', error.message)
      return
    }

    window.location.replace('/login')
  }

  return (
    <aside className="nexaflow-sidebar">
      <h2 className="nexaflow-logo">
        NexaFlow <span>AI</span>
      </h2>

      <div className="nexaflow-business-selector">
        <label>CURRENT BUSINESS</label>

        {loading ? (
          <p className="nexaflow-business-loading">Loading businesses...</p>
        ) : businesses.length === 0 ? (
          <p className="nexaflow-business-loading">No businesses found</p>
        ) : (
          <div className="nexaflow-business-list">
            {businesses.map((business, index) => {
              const selected = selectedBusinessId === business.id
              const duplicateName = businessNameCounts[business.name] > 1

              return (
                <button
                  key={business.id}
                  type="button"
                  className={`nexaflow-business-option ${
                    selected ? 'selected' : ''
                  }`}
                  onClick={() => setSelectedBusinessId(business.id)}
                  aria-pressed={selected}
                >
                  <span className="nexaflow-business-name">
                    {business.name}
                  </span>

                  <span className="nexaflow-business-details">
                    {duplicateName
                      ? `Workspace ${index + 1} · ${business.role}`
                      : business.role}
                  </span>

                  {selected && (
                    <span className="nexaflow-business-check">✓</span>
                  )}
                </button>
              )
            })}
          </div>
        )}

        {error && <p className="nexaflow-business-error">{error}</p>}
      </div>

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

      <button
        type="button"
        className="nexaflow-signout"
        onClick={handleSignOut}
      >
        Sign Out
      </button>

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
          display: flex;
          flex-direction: column;
        }

        .nexaflow-logo {
          font-size: 23px;
          margin: 0 0 30px;
          color: #fff;
        }

        .nexaflow-logo span {
          color: #3985ff;
        }

        .nexaflow-business-selector {
          margin-bottom: 30px;
        }

        .nexaflow-business-selector label {
          display: block;
          color: #71819b;
          font-size: 11px;
          letter-spacing: 1.2px;
          margin-bottom: 9px;
        }

        .nexaflow-business-list {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .nexaflow-business-option {
          position: relative;
          width: 100%;
          box-sizing: border-box;
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 5px;
          padding: 12px;
          color: #c0cce0;
          background: #111d31;
          border: 1px solid #30476a;
          border-radius: 8px;
          text-align: left;
          cursor: pointer;
        }

        .nexaflow-business-option:hover {
          background: #1a2b46;
          border-color: #3985ff;
        }

        .nexaflow-business-option.selected {
          background: #1d3760;
          border-color: #3985ff;
        }

        .nexaflow-business-name {
          color: #fff;
          font-size: 14px;
          font-weight: 600;
          padding-right: 20px;
        }

        .nexaflow-business-details {
          color: #8d9bb1;
          font-size: 11px;
          text-transform: capitalize;
        }

        .nexaflow-business-check {
          position: absolute;
          right: 12px;
          top: 12px;
          color: #65a3ff;
          font-size: 16px;
          font-weight: bold;
        }

        .nexaflow-business-loading {
          color: #8d9bb1;
          font-size: 13px;
        }

        .nexaflow-business-error {
          color: #ff8b8b;
          font-size: 12px;
          margin-top: 8px;
          overflow-wrap: anywhere;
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

        .nexaflow-signout {
          width: 100%;
          margin-top: auto;
          padding: 13px;
          color: #ff9b9b;
          background: #211b29;
          border: 1px solid #63404a;
          border-radius: 8px;
          font-size: 15px;
          font-weight: 600;
          cursor: pointer;
          transition: background 0.2s, border-color 0.2s;
        }

        .nexaflow-signout:hover {
          background: #38212b;
          border-color: #ff7777;
          color: #fff;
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

          .nexaflow-business-selector {
            margin-bottom: 16px;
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

          .nexaflow-signout {
            margin-top: 16px;
          }
        }
      `}</style>
    </aside>
  )
}