'use client'

import Sidebar from './components/Sidebar'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { supabase } from './supabase'
import { useBusiness } from './components/BusinessContextProvider'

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
    href: '/follow-ups',
    available: true,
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
  const { selectedBusinessId, loading: businessLoading } = useBusiness()

  const [authChecked, setAuthChecked] = useState(false)
  const [totalLeads, setTotalLeads] = useState<number | null>(null)
  const [qualifiedLeads, setQualifiedLeads] = useState<number | null>(null)
  const [totalAppointments, setTotalAppointments] = useState<number | null>(null)
  const [totalSales, setTotalSales] = useState<number | null>(null)
  const [revenueReceived, setRevenueReceived] = useState<number | null>(null)
  const [outstandingAmount, setOutstandingAmount] = useState<number | null>(null)
  const [convertedLeads, setConvertedLeads] = useState<number | null>(null)
  const [conversionRate, setConversionRate] = useState<number | null>(null)
  const [dashboardError, setDashboardError] = useState('')
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let active = true

    async function loadDashboard() {
      try {
        const { data, error } = await supabase.auth.getSession()

        if (error || !data.session) {
          window.location.replace('/login')
          return
        }

        if (active) {
          setAuthChecked(true)
        }

        if (businessLoading || !selectedBusinessId) {
          return
        }

        setIsLoading(true)

        const headers = {
          Authorization: `Bearer ${data.session.access_token}`,
          'x-business-id': selectedBusinessId,
        }

        const [response, appointmentsResponse, salesResponse] =
          await Promise.all([
            fetch('/api/leads', { headers }),
            fetch('/api/appointments', { headers }),
            fetch('/api/sales', { headers }),
          ])

        const [result, appointmentsResult, salesResult] = await Promise.all([
          response.json(),
          appointmentsResponse.json(),
          salesResponse.json(),
        ])

        if (!response.ok) {
          throw new Error(result.error || 'Unable to load leads.')
        }

        if (!appointmentsResponse.ok) {
          throw new Error(
            appointmentsResult.error || 'Unable to load appointments.'
          )
        }

        if (!salesResponse.ok) {
          throw new Error(
            salesResult.error || 'Unable to load sales information.'
          )
        }

        if (
          typeof salesResult.totalSales !== 'number' ||
          typeof salesResult.revenueReceived !== 'number' ||
          typeof salesResult.outstandingAmount !== 'number' ||
          !Array.isArray(salesResult.sales)
        ) {
          throw new Error('The sales API returned an invalid response.')
        }

        const qualifiedCount = result.leads.filter(
          (lead: { status?: string }) => lead.status === 'Qualified'
        ).length

        const convertedLeadIds = new Set<string>(
          salesResult.sales
            .filter(
              (sale: { lead_id?: string | null }) =>
                typeof sale.lead_id === 'string' && sale.lead_id.length > 0
            )
            .map((sale: { lead_id: string }) => sale.lead_id)
        )

        const convertedLeadCount = convertedLeadIds.size

        const calculatedConversionRate =
          result.totalLeads > 0
            ? (convertedLeadCount / result.totalLeads) * 100
            : 0

        if (active) {
          setTotalLeads(result.totalLeads)
          setQualifiedLeads(qualifiedCount)
          setTotalAppointments(appointmentsResult.totalAppointments)
          setTotalSales(salesResult.totalSales)
          setRevenueReceived(salesResult.revenueReceived)
          setOutstandingAmount(salesResult.outstandingAmount)
          setConvertedLeads(convertedLeadCount)
          setConversionRate(calculatedConversionRate)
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
          setTotalLeads(null)
          setQualifiedLeads(null)
          setTotalAppointments(null)
          setTotalSales(null)
          setRevenueReceived(null)
          setOutstandingAmount(null)
          setConvertedLeads(null)
          setConversionRate(null)
        }
      } finally {
        if (active) {
          setIsLoading(false)
        }
      }
    }

    void loadDashboard()

    return () => {
      active = false
    }
  }, [selectedBusinessId, businessLoading])

  const formatCurrency = (amount: number | null) => {
    if (amount === null) return isLoading ? 'Loading...' : '—'

    return new Intl.NumberFormat('en-ZA', {
      style: 'currency',
      currency: 'ZAR',
      minimumFractionDigits: 2,
    }).format(amount)
  }

  const formatNumber = (value: number | null) => {
    if (value === null) return isLoading ? 'Loading...' : '—'
    return value
  }

  // Do not render the dashboard until authentication is confirmed.
  if (!authChecked) {
    return (
      <main style={styles.loadingPage}>
        <p style={styles.loadingText}>Checking your session...</p>
      </main>
    )
  }

  return (
    <main className="dashboard-page" style={styles.page}>
      <Sidebar active="/" />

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
          <div style={styles.errorMessage}>{dashboardError}</div>
        )}

        <section style={styles.stats}>
          <div style={styles.statCard}>
            <p style={styles.statLabel}>Total Leads</p>
            <h2 style={styles.statNumber}>{formatNumber(totalLeads)}</h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Qualified Leads</p>
            <h2 style={styles.statNumber}>{formatNumber(qualifiedLeads)}</h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Appointments</p>
            <h2 style={styles.statNumber}>{formatNumber(totalAppointments)}</h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Total Sales</p>
            <h2 style={styles.statNumber}>{formatCurrency(totalSales)}</h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Revenue Received</p>
            <h2 style={styles.statNumber}>{formatCurrency(revenueReceived)}</h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Outstanding</p>
            <h2 style={styles.statNumber}>{formatCurrency(outstandingAmount)}</h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Converted Leads</p>
            <h2 style={styles.statNumber}>{formatNumber(convertedLeads)}</h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Conversion Rate</p>
            <h2 style={styles.statNumber}>
              {conversionRate === null
                ? isLoading ? 'Loading...' : '—'
                : `${conversionRate.toFixed(1)}%`}
            </h2>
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
                <span style={styles.featureNumber}>{feature.number}</span>
                <h3 style={styles.featureTitle}>{feature.title}</h3>
                <p style={styles.featureDescription}>
                  {feature.description}
                </p>

                {feature.available && feature.href ? (
                  <Link href={feature.href} style={styles.featureLink}>
                    Open feature {'→'}
                  </Link>
                ) : (
                  <span style={styles.comingSoon}>Coming soon</span>
                )}
              </div>
            ))}
          </div>
        </section>
      </section>

      <style jsx>{`
        @media (max-width: 700px) {
          .dashboard-page {
            flex-direction: column !important;
            width: 100%;
            min-width: 0;
          }
        }
      `}</style>
    </main>
  )
}

const styles: Record<string, React.CSSProperties> = {
  loadingPage: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: '#080d19',
    color: '#ffffff',
    fontFamily: 'Arial, sans-serif',
  },
  loadingText: {
    color: '#8d9bb1',
    fontSize: '15px',
  },
  page: {
    minHeight: '100vh',
    display: 'flex',
    background: '#080d19',
    color: '#ffffff',
    fontFamily: 'Arial, sans-serif',
  },
  content: {
    flex: 1,
    minWidth: 0,
    padding: '35px',
    boxSizing: 'border-box',
  },
  header: { marginBottom: '35px' },
  heading: { fontSize: '30px', margin: '0 0 8px' },
  subtitle: { color: '#8d9bb1', margin: 0 },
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
    minWidth: 0,
    boxSizing: 'border-box',
  },
  statLabel: {
    color: '#9aa9bf',
    margin: '0 0 12px',
    fontSize: '14px',
  },
  statNumber: {
    fontSize: '30px',
    margin: 0,
    minHeight: '36px',
    overflowWrap: 'anywhere',
  },
  sectionHeading: { fontSize: '22px', margin: '0 0 8px' },
  sectionSubtitle: { color: '#8d9bb1', margin: '0 0 22px' },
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
    minWidth: 0,
    boxSizing: 'border-box',
  },
  featureNumber: {
    color: '#3985ff',
    fontSize: '13px',
    fontWeight: 700,
  },
  featureTitle: { fontSize: '18px', margin: '16px 0 9px' },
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