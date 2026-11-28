'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { supabase } from './supabase'

const features = [
  {
    number: '01',
    title: 'Lead Capture',
    description: 'Capture and manage new customer enquiries.',
    href: '/leads',
    available: true,
  },
  {
    number: '02',
    title: 'Instant AI Responses',
    description: 'Respond to customer enquiries automatically.',
    available: false,
  },
  {
    number: '03',
    title: 'Lead Qualification',
    description: 'Identify and prioritise promising leads.',
    available: false,
  },
  {
    number: '04',
    title: 'Automated Follow-ups',
    description: 'Automatically follow up with potential customers.',
    available: false,
  },
  {
    number: '05',
    title: 'Appointment Booking',
    description: 'Manage customer appointments.',
    available: false,
  },
  {
    number: '06',
    title: 'Revenue Dashboard',
    description: 'Monitor business performance and revenue.',
    available: false,
  },
]

export default function Dashboard() {
  const [totalLeads, setTotalLeads] = useState<number | null>(null)
  const [dashboardError, setDashboardError] = useState('')

  useEffect(() => {
    let active = true

    async function loadDashboard() {
      try {
        const { data, error } = await supabase.auth.getSession()

        if (error) {
          throw new Error(error.message)
        }

        if (!data.session) {
          if (active) {
            setDashboardError('Please sign in to view your dashboard.')
          }
          return
        }

        const response = await fetch('/api/leads', {
          headers: {
            Authorization: `Bearer ${data.session.access_token}`,
          },
        })

        const result = await response.json()

        console.log('LEADS API RESPONSE:', JSON.stringify(result))

        if (active) {
          setTotalLeads(result.totalLeads ?? 0)
          setDashboardError('')
        }
      } catch (error) {
        console.error('Dashboard loading error:', error)

        if (active) {
          setDashboardError(
            error instanceof Error
              ? error.message
              : 'Unable to load dashboard information.'
          )
        }
      }
    }

    loadDashboard()

    return () => {
      active = false
    }
  }, [])

  return (
    <main style={styles.page}>
      <aside style={styles.sidebar}>
        <h2 style={styles.logo}>
          NexaFlow <span style={styles.logoAI}>AI</span>
        </h2>

        <p style={styles.menuLabel}>MAIN MENU</p>

        <Link href="/" style={styles.activeLink}>
          Dashboard
        </Link>

        <Link href="/leads" style={styles.navLink}>
          Lead Management
        </Link>
      </aside>

      <section style={styles.content}>
        <header style={styles.header}>
          <div>
            <h1 style={styles.heading}>Dashboard</h1>
            <p style={styles.subtitle}>
              Welcome to your NexaFlow AI workspace.
            </p>
          </div>
        </header>

        {dashboardError && (
          <div style={styles.errorMessage}>
            {dashboardError}
          </div>
        )}

        <section style={styles.stats}>
          <div style={styles.statCard}>
            <p style={styles.statLabel}>Total Leads</p>
            <h2 style={styles.statNumber}>
              {totalLeads === null ? '—' : totalLeads}
            </h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Qualified Leads</p>
            <h2 style={styles.statNumber}>—</h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Appointments</p>
            <h2 style={styles.statNumber}>—</h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Revenue</p>
            <h2 style={styles.statNumber}>—</h2>
          </div>
        </section>

        <section>
          <h2 style={styles.sectionHeading}>Your Features</h2>
          <p style={styles.sectionSubtitle}>
            Everything you need to manage your business in one place.
          </p>

          <div style={styles.featureGrid}>
            {features.map((feature) => (
              <div key={feature.number} style={styles.featureCard}>
                <span style={styles.featureNumber}>
                  {feature.number}
                </span>

                <h3 style={styles.featureTitle}>
                  {feature.title}
                </h3>

                <p style={styles.featureDescription}>
                  {feature.description}
                </p>

                {feature.available && feature.href ? (
                  <Link href={feature.href} style={styles.featureLink}>
                    Open feature →
                  </Link>
                ) : (
                  <span style={styles.comingSoon}>
                    Coming soon
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      </section>
    </main>
  )
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: '100vh',
    display: 'flex',
    background: '#080d19',
    color: '#ffffff',
    fontFamily: 'Arial, sans-serif',
  },
  sidebar: {
    width: '240px',
    flexShrink: 0,
    background: '#0d1525',
    borderRight: '1px solid #1d293d',
    padding: '30px 20px',
    boxSizing: 'border-box',
  },
  logo: {
    fontSize: '23px',
    margin: '0 0 50px',
  },
  logoAI: {
    color: '#3985ff',
  },
  menuLabel: {
    color: '#71819b',
    fontSize: '11px',
    letterSpacing: '1.5px',
    marginBottom: '15px',
  },
  navLink: {
    display: 'block',
    color: '#aab6c9',
    textDecoration: 'none',
    padding: '13px',
    borderRadius: '8px',
    marginBottom: '8px',
  },
  activeLink: {
    display: 'block',
    color: '#ffffff',
    background: '#1d3760',
    textDecoration: 'none',
    padding: '13px',
    borderRadius: '8px',
    marginBottom: '8px',
  },
  content: {
    flex: 1,
    minWidth: 0,
    padding: '35px',
  },
  header: {
    marginBottom: '35px',
  },
  heading: {
    fontSize: '30px',
    margin: '0 0 8px',
  },
  subtitle: {
    color: '#8d9bb1',
    margin: 0,
  },
  errorMessage: {
    background: '#351b25',
    border: '1px solid #713344',
    color: '#ffb8c5',
    padding: '14px 18px',
    borderRadius: '8px',
    marginBottom: '22px',
  },
  stats: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
    gap: '18px',
    marginBottom: '40px',
  },
  statCard: {
    background: '#111a2b',
    border: '1px solid #1d293d',
    padding: '22px',
    borderRadius: '12px',
  },
  statLabel: {
    color: '#9aa9bf',
    margin: '0 0 12px',
    fontSize: '14px',
  },
  statNumber: {
    fontSize: '30px',
    margin: 0,
  },
  sectionHeading: {
    fontSize: '22px',
    margin: '0 0 8px',
  },
  sectionSubtitle: {
    color: '#8d9bb1',
    margin: '0 0 22px',
  },
  featureGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
    gap: '18px',
  },
  featureCard: {
    background: '#111a2b',
    border: '1px solid #1d293d',
    borderRadius: '12px',
    padding: '22px',
    minHeight: '170px',
  },
  featureNumber: {
    color: '#3985ff',
    fontSize: '13px',
    fontWeight: 700,
  },
  featureTitle: {
    fontSize: '18px',
    margin: '16px 0 9px',
  },
  featureDescription: {
    color: '#9aa9bf',
    fontSize: '14px',
    lineHeight: 1.6,
    minHeight: '45px',
  },
  featureLink: {
    display: 'inline-block',
    color: '#5c9aff',
    textDecoration: 'none',
    fontSize: '14px',
    marginTop: '10px',
  },
  comingSoon: {
    display: 'inline-block',
    color: '#71819b',
    fontSize: '13px',
    marginTop: '10px',
  },
}