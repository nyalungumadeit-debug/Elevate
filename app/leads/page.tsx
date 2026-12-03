'use client'
import Sidebar from '../components/Sidebar'

import { useEffect, useState } from 'react'
import type { FormEvent, CSSProperties } from 'react'
import Link from 'next/link'
import { supabase } from '../supabase'

type Lead = {
  id: string
  name: string
  email: string
  phone: string
  enquiry: string
  status: string
  ai_response: string | null
  created_at: string
}

const leadStatuses = [
  'New',
  'Qualified',
  'Contacted',
  'Converted',
  'Lost',
]

export default function LeadsPage() {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [enquiry, setEnquiry] = useState('')
  const [leads, setLeads] = useState<Lead[]>([])
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [statusError, setStatusError] = useState('')
  const [loading, setLoading] = useState(false)
  const [updatingLeadId, setUpdatingLeadId] = useState<string | null>(null)

  useEffect(() => {
    async function loadLeads() {
      try {
        const { data, error: sessionError } =
          await supabase.auth.getSession()

        if (sessionError || !data.session) {
          setError('Please sign in to view your leads.')
          return
        }

        const response = await fetch('/api/leads', {
          headers: {
            Authorization: `Bearer ${data.session.access_token}`,
          },
        })

        const result = await response.json()

        if (!response.ok) {
          throw new Error(result.error || 'Unable to load leads.')
        }

        setLeads(result.leads ?? [])
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Unable to load leads.'
        )
      }
    }

    loadLeads()
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    setError('')
    setLoading(true)

    try {
      const { data, error: sessionError } =
        await supabase.auth.getSession()

      if (sessionError || !data.session) {
        throw new Error('Please sign in before saving a lead.')
      }

      const response = await fetch('/api/leads', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${data.session.access_token}`,
        },
        body: JSON.stringify({ name, email, phone, enquiry }),
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to save the lead.')
      }

      setLeads((currentLeads) => [result.lead, ...currentLeads])
      setName('')
      setEmail('')
      setPhone('')
      setEnquiry('')
      setMessage('Lead and AI response saved successfully.')
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Something went wrong.'
      )
    } finally {
      setLoading(false)
    }
  }

  async function handleStatusChange(
    leadId: string,
    newStatus: string
  ) {
    setStatusError('')
    setMessage('')
    setUpdatingLeadId(leadId)

    try {
      const { data, error: sessionError } =
        await supabase.auth.getSession()

      if (sessionError || !data.session) {
        throw new Error('Please sign in before updating a lead.')
      }

      const response = await fetch(`/api/leads/${leadId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${data.session.access_token}`,
        },
        body: JSON.stringify({ status: newStatus }),
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to update lead status.')
      }

      setLeads((currentLeads) =>
        currentLeads.map((lead) =>
          lead.id === leadId ? result.lead : lead
        )
      )

      setMessage('Lead status updated successfully.')
    } catch (err) {
      setStatusError(
        err instanceof Error
          ? err.message
          : 'Unable to update lead status.'
      )
    } finally {
      setUpdatingLeadId(null)
    }
  }

  return (
    <main style={styles.page}>
      <Sidebar active="/leads" />

      <section style={styles.content}>
        <header style={styles.header}>
          <Link href="/" style={styles.backLink}>
            â† Back to Dashboard
          </Link>

          <div>
            <h1 style={styles.heading}>Lead Management</h1>
            <p style={styles.subtitle}>
              Capture and manage your business leads.
            </p>
          </div>
        </header>

        <div style={styles.stats}>
          <div style={styles.statCard}>
            <p style={styles.statLabel}>Total Leads</p>
            <h2 style={styles.statNumber}>{leads.length}</h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>New Leads</p>
            <h2 style={styles.statNumber}>
              {leads.filter((lead) => lead.status === 'New').length}
            </h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Qualified Leads</p>
            <h2 style={styles.statNumber}>
              {leads.filter((lead) => lead.status === 'Qualified').length}
            </h2>
          </div>
        </div>

        <section style={styles.card}>
          <h2 style={styles.cardHeading}>Add a New Lead</h2>

          <form onSubmit={handleSubmit} style={styles.form}>
            <label style={styles.label}>
              Full Name
              <input
                style={styles.input}
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Enter full name"
                required
              />
            </label>

            <label style={styles.label}>
              Email Address
              <input
                style={styles.input}
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="Enter email address"
                required
              />
            </label>

            <label style={styles.label}>
              Phone Number
              <input
                style={styles.input}
                type="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="Enter phone number"
                required
              />
            </label>

            <label style={styles.label}>
              Enquiry Details
              <textarea
                style={styles.textarea}
                value={enquiry}
                onChange={(event) => setEnquiry(event.target.value)}
                placeholder="What is the customer interested in?"
                required
              />
            </label>

            {message && <p style={styles.success}>{message}</p>}
            {error && <p style={styles.error}>{error}</p>}

            <button
              type="submit"
              disabled={loading}
              style={styles.submitButton}
            >
              {loading ? 'Saving Lead...' : 'Save Lead'}
            </button>
          </form>
        </section>

        <section style={styles.card}>
          <h2 style={styles.cardHeading}>Recent Leads</h2>

          {statusError && (
            <p style={styles.error}>{statusError}</p>
          )}

          {leads.length === 0 ? (
            <p style={styles.emptyText}>
              No leads found for this account yet.
            </p>
          ) : (
            <div style={styles.tableWrapper}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Name</th>
                    <th style={styles.th}>Email</th>
                    <th style={styles.th}>Phone</th>
                    <th style={styles.th}>Enquiry</th>
                    <th style={styles.th}>AI Response</th>
                    <th style={styles.th}>Status</th>
                  </tr>
                </thead>

                <tbody>
                  {leads.map((lead) => (
                    <tr key={lead.id}>
                      <td style={styles.td}>{lead.name}</td>
                      <td style={styles.td}>{lead.email}</td>
                      <td style={styles.td}>{lead.phone}</td>
                      <td style={styles.td}>{lead.enquiry}</td>
                      <td style={styles.aiResponse}>
                        {lead.ai_response || 'No AI response available.'}
                      </td>
                      <td style={styles.td}>
                        <select
                          style={styles.statusSelect}
                          value={lead.status}
                          disabled={updatingLeadId === lead.id}
                          onChange={(event) =>
                            handleStatusChange(
                              lead.id,
                              event.target.value
                            )
                          }
                        >
                          {leadStatuses.map((status) => (
                            <option key={status} value={status}>
                              {status}
                            </option>
                          ))}
                        </select>

                        {updatingLeadId === lead.id && (
                          <p style={styles.updatingText}>
                            Saving...
                          </p>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </section>
    </main>
  )
}

const styles: Record<string, CSSProperties> = {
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
    display: 'flex',
    justifyContent: 'flex-start',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '25px',
    marginBottom: '30px',
  },
  heading: {
    fontSize: '30px',
    margin: '0 0 8px',
  },
  subtitle: {
    color: '#8d9bb1',
    margin: 0,
  },
  backLink: {
    color: '#5c9aff',
    textDecoration: 'none',
  },
  stats: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '18px',
    marginBottom: '25px',
  },
  statCard: {
    background: '#111a2b',
    border: '1px solid #1d293d',
    padding: '22px',
    borderRadius: '12px',
    minWidth: '190px',
  },
  statLabel: {
    color: '#9aa9bf',
    margin: '0 0 10px',
  },
  statNumber: {
    fontSize: '28px',
    margin: 0,
  },
  card: {
    background: '#111a2b',
    border: '1px solid #1d293d',
    padding: '25px',
    borderRadius: '12px',
    marginBottom: '25px',
  },
  cardHeading: {
    fontSize: '20px',
    marginTop: 0,
    marginBottom: '22px',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '17px',
    maxWidth: '650px',
  },
  label: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    fontWeight: 600,
    fontSize: '14px',
  },
  input: {
    padding: '13px',
    background: '#0b1424',
    color: '#ffffff',
    border: '1px solid #34445e',
    borderRadius: '7px',
    fontSize: '15px',
    width: '100%',
    boxSizing: 'border-box',
  },
  textarea: {
    padding: '13px',
    background: '#0b1424',
    color: '#ffffff',
    border: '1px solid #34445e',
    borderRadius: '7px',
    fontSize: '15px',
    minHeight: '100px',
    resize: 'vertical',
    fontFamily: 'Arial, sans-serif',
  },
  submitButton: {
    padding: '14px 20px',
    background: '#2878ed',
    color: '#ffffff',
    border: 'none',
    borderRadius: '7px',
    fontSize: '15px',
    fontWeight: 600,
    cursor: 'pointer',
    alignSelf: 'flex-start',
  },
  statusSelect: {
    padding: '9px',
    background: '#0b1424',
    color: '#ffffff',
    border: '1px solid #34445e',
    borderRadius: '7px',
    fontSize: '13px',
    minWidth: '120px',
    cursor: 'pointer',
  },
  updatingText: {
    color: '#9aa9bf',
    fontSize: '12px',
    margin: '6px 0 0',
  },
  success: {
    color: '#4ade80',
    margin: 0,
  },
  error: {
    color: '#f87171',
    margin: '0 0 12px',
  },
  emptyText: {
    color: '#9aa9bf',
  },
  tableWrapper: {
    overflowX: 'auto',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    textAlign: 'left',
  },
  th: {
    padding: '12px',
    borderBottom: '1px solid #34445e',
    color: '#9aa9bf',
    fontSize: '13px',
  },
  td: {
    padding: '12px',
    borderBottom: '1px solid #1d293d',
    fontSize: '14px',
    verticalAlign: 'top',
  },
  aiResponse: {
    padding: '12px',
    borderBottom: '1px solid #1d293d',
    fontSize: '14px',
    lineHeight: 1.6,
    verticalAlign: 'top',
    minWidth: '280px',
    maxWidth: '450px',
    whiteSpace: 'pre-wrap',
    color: '#c6d8f5',
  },
}
