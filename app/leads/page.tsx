'use client'

import Sidebar from '../components/Sidebar'
import { useEffect, useState } from 'react'
import type { FormEvent, CSSProperties } from 'react'
import Link from 'next/link'
import { supabase } from '../supabase'
import { useBusiness } from '../components/BusinessContextProvider'
import PhoneNumberInput from '@/app/components/PhoneNumberInput'
import { parsePhoneNumber } from 'libphonenumber-js/max'

type Lead = {
  id: string
  name: string
  email: string
  phone: string
  enquiry: string
  status: string
  ai_response: string | null
  ai_priority: string | null
  ai_main_problem: string | null
  ai_recommended_action: string | null
  ai_summary: string | null
  ai_category: string | null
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
  const {
    selectedBusinessId,
    loading: businessLoading,
  } = useBusiness()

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
    let active = true

    async function loadLeads() {
      if (businessLoading) return

      if (!selectedBusinessId) {
        setLeads([])
        setError('No business selected. Please select a business first.')
        return
      }

      setError('')
      setLeads([])

      try {
        const { data, error: sessionError } =
          await supabase.auth.getSession()

        if (sessionError || !data.session) {
          if (active) {
            setError('Please sign in to view your leads.')
          }
          return
        }

        const response = await fetch('/api/leads', {
          headers: {
            Authorization: `Bearer ${data.session.access_token}`,
            'x-business-id': selectedBusinessId,
          },
          cache: 'no-store',
        })

        const result = await response.json()

        if (!response.ok) {
          throw new Error(result.error || 'Unable to load leads.')
        }

        if (active) {
          setLeads(result.leads ?? [])
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to load leads.'
          )
        }
      }
    }

    loadLeads()

    return () => {
      active = false
    }
  }, [selectedBusinessId, businessLoading])

  async function refreshLead(
    leadId: string,
    accessToken: string,
    businessId: string
  ) {
    try {
      const response = await fetch('/api/leads', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'x-business-id': businessId,
        },
        cache: 'no-store',
      })

      if (!response.ok) return false

      const result = await response.json()

      const updatedLead = (result.leads ?? []).find(
        (lead: Lead) => lead.id === leadId
      )

      if (updatedLead) {
        setLeads((currentLeads) =>
          currentLeads.map((lead) =>
            lead.id === leadId ? updatedLead : lead
          )
        )

        return Boolean(updatedLead.ai_response)
      }
    } catch (err) {
      console.error('LEAD REFRESH ERROR:', err)
    }

    return false
  }

  async function checkForAIResponse(
    leadId: string,
    accessToken: string,
    businessId: string
  ) {
    const maxAttempts = 12

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 5000))

      const completed = await refreshLead(
        leadId,
        accessToken,
        businessId
      )

      if (completed) {
        setMessage('AI response generated successfully.')
        return
      }
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    setError('')

    if (businessLoading || !selectedBusinessId) {
      setError('Please wait for a business to be selected before saving.')
      return
    }
    let parsedPhone

    try {
      parsedPhone = parsePhoneNumber(phone, { extract: false })
    } catch {
      parsedPhone = undefined
    }

   if (
      !parsedPhone ||
      !parsedPhone.isPossible() ||
      !parsedPhone.isValid()
    ) {
      setError('Enter a valid international phone number.')
      return
    }

    setLoading(true)

    try {
      const { data, error: sessionError } =
        await supabase.auth.getSession()

      if (sessionError || !data.session) {
        throw new Error('Please sign in before saving a lead.')
      }

      const businessId = selectedBusinessId

      const response = await fetch('/api/leads', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${data.session.access_token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({ name, email, phone, enquiry }),
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to save the lead.')
      }

      setLeads((currentLeads) => [
        result.lead,
        ...currentLeads.filter((lead) => lead.id !== result.lead.id),
      ])

      setName('')
      setEmail('')
      setPhone('')
      setEnquiry('')

      setMessage('Lead saved successfully. AI response is being generated.')

      void checkForAIResponse(
        result.lead.id,
        data.session.access_token,
        businessId
      )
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

    if (businessLoading || !selectedBusinessId) {
      setStatusError('Please select a business before updating a lead.')
      return
    }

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
          'x-business-id': selectedBusinessId,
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
    <main className="leads-page" style={styles.page}>
      <Sidebar active="/leads" />

      <section className="leads-content" style={styles.content}>
        <header style={styles.header}>
          <Link href="/" style={styles.backLink}>
            Back to Dashboard
          </Link>

          <div>
            <h1 style={styles.heading}>Lead Management</h1>
            <p style={styles.subtitle}>
              Capture and manage your business leads.
            </p>
          </div>
        </header>

        {businessLoading && (
          <p style={styles.emptyText}>Loading your businesses...</p>
        )}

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
              <PhoneNumberInput
  value={phone}
  onChange={setPhone}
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
              disabled={loading || businessLoading || !selectedBusinessId}
              style={styles.submitButton}
            >
              {loading ? 'Saving Lead...' : 'Save Lead'}
            </button>
          </form>
        </section>

        <section style={styles.card}>
          <h2 style={styles.cardHeading}>Recent Leads</h2>

          {statusError && <p style={styles.error}>{statusError}</p>}

          {leads.length === 0 ? (
            <p style={styles.emptyText}>
              {businessLoading
                ? 'Loading leads...'
                : 'No leads found for this business yet.'}
            </p>
          ) : (
            <>
              <div className="lead-desktop-table" style={styles.tableWrapper}>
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
  <p style={{ marginTop: 0 }}>
    {lead.ai_response?.trim() || 'Generating AI response...'}
  </p>

  <details style={{ marginTop: '12px' }}>
    <summary
      style={{
        color: '#60a5fa',
        cursor: 'pointer',
        fontWeight: 600,
      }}
    >
      View AI Analysis
    </summary>

    <div style={{ marginTop: '12px', lineHeight: 1.7 }}>
      <p><strong>Priority:</strong> {lead.ai_priority || 'Not available'}</p>
      <p><strong>Category:</strong> {lead.ai_category || 'Not available'}</p>
      <p><strong>Main Problem:</strong> {lead.ai_main_problem || 'Not available'}</p>
      <p><strong>Recommended Action:</strong> {lead.ai_recommended_action || 'Not available'}</p>
      <p><strong>Summary:</strong> {lead.ai_summary || 'Not available'}</p>
    </div>
  </details>
</td>
                        <td style={styles.td}>
                          <select
                            style={styles.statusSelect}
                            value={lead.status}
                            disabled={updatingLeadId === lead.id}
                            onChange={(event) =>
                              handleStatusChange(lead.id, event.target.value)
                            }
                          >
                            {leadStatuses.map((status) => (
                              <option key={status} value={status}>
                                {status}
                              </option>
                            ))}
                          </select>

                          {updatingLeadId === lead.id && (
                            <p style={styles.updatingText}>Saving...</p>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="lead-mobile-list">
                {leads.map((lead) => (
                  <article key={lead.id} className="lead-mobile-card">
                    <div className="lead-mobile-heading">
                      <h3>{lead.name}</h3>
                      <span className="lead-mobile-status">
                        {lead.status}
                      </span>
                    </div>

                    <div className="lead-mobile-details">
                      <p>
                        <strong>Email</strong>
                        <span>{lead.email}</span>
                      </p>
                      <p>
                        <strong>Phone</strong>
                        <span>{lead.phone}</span>
                      </p>
                    </div>

                    <div className="lead-mobile-section">
                      <strong>Enquiry</strong>
                      <p>{lead.enquiry}</p>
                    </div>

                    <div className="lead-mobile-section">
  <strong>AI Response</strong>
  <p>{lead.ai_response || 'Generating AI response...'}</p>

  <details style={{ marginTop: '12px' }}>
    <summary
      style={{
        color: '#60a5fa',
        cursor: 'pointer',
        fontWeight: 600,
      }}
    >
      View AI Analysis
    </summary>

    <div style={{ marginTop: '12px', lineHeight: 1.7 }}>
      <p><strong>Priority:</strong> {lead.ai_priority || 'Not available'}</p>
      <p><strong>Category:</strong> {lead.ai_category || 'Not available'}</p>
      <p><strong>Main Problem:</strong> {lead.ai_main_problem || 'Not available'}</p>
      <p><strong>Recommended Action:</strong> {lead.ai_recommended_action || 'Not available'}</p>
      <p><strong>Summary:</strong> {lead.ai_summary || 'Not available'}</p>
    </div>
  </details>
</div>

                    <div className="lead-mobile-edit">
                      <label htmlFor={`mobile-status-${lead.id}`}>
                        Update status
                      </label>

                      <select
                        id={`mobile-status-${lead.id}`}
                        style={styles.statusSelect}
                        value={lead.status}
                        disabled={updatingLeadId === lead.id}
                        onChange={(event) =>
                          handleStatusChange(lead.id, event.target.value)
                        }
                      >
                        {leadStatuses.map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>

                      {updatingLeadId === lead.id && (
                        <span className="lead-saving">Saving...</span>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
      </section>

      <style jsx>{`
        .lead-mobile-list {
          display: none;
        }

        @media (max-width: 700px) {
          .leads-page {
            flex-direction: column !important;
            width: 100%;
            min-height: 100vh;
          }

          .leads-content {
            width: 100%;
            min-width: 0;
            box-sizing: border-box;
            padding: 20px 14px !important;
          }

          .lead-desktop-table {
            display: none !important;
          }

          .lead-mobile-list {
            display: grid;
            grid-template-columns: minmax(0, 1fr);
            gap: 14px;
            width: 100%;
          }

          .lead-mobile-card {
            min-width: 0;
            box-sizing: border-box;
            padding: 16px;
            border: 1px solid #293952;
            border-radius: 10px;
            background: #0b1424;
            overflow-wrap: anywhere;
          }

          .lead-mobile-heading {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            flex-wrap: wrap;
            gap: 10px;
            margin-bottom: 16px;
          }

          .lead-mobile-heading h3 {
            color: #ffffff;
            font-size: 17px;
            margin: 0;
          }

          .lead-mobile-status {
            color: #9fc5ff;
            background: #1d3760;
            border-radius: 6px;
            padding: 5px 9px;
            font-size: 12px;
          }

          .lead-mobile-details {
            display: grid;
            gap: 10px;
            margin-bottom: 16px;
          }

          .lead-mobile-details p {
            display: grid;
            gap: 4px;
            margin: 0;
            color: #c6d8f5;
            font-size: 13px;
            overflow-wrap: anywhere;
          }

          .lead-mobile-details strong,
          .lead-mobile-section strong {
            color: #9aa9bf;
            font-size: 12px;
          }

          .lead-mobile-section {
            border-top: 1px solid #293952;
            padding-top: 12px;
            margin-top: 12px;
          }

          .lead-mobile-section p {
            color: #c6d8f5;
            font-size: 13px;
            line-height: 1.6;
            white-space: pre-wrap;
            overflow-wrap: anywhere;
            margin: 7px 0 0;
          }

          .lead-mobile-edit {
            display: grid;
            gap: 8px;
            border-top: 1px solid #293952;
            padding-top: 14px;
            margin-top: 14px;
          }

          .lead-mobile-edit label {
            color: #9aa9bf;
            font-size: 13px;
            font-weight: 600;
          }

          .lead-mobile-edit select {
            width: 100%;
            box-sizing: border-box;
          }

          .lead-saving {
            color: #9aa9bf;
            font-size: 12px;
          }
        }
      `}</style>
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
  content: {
    flex: 1,
    minWidth: 0,
    padding: '35px',
    boxSizing: 'border-box',
  },
  header: {
    display: 'flex',
    justifyContent: 'flex-start',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '20px',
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
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
    gap: '14px',
    marginBottom: '25px',
  },
  statCard: {
    background: '#111a2b',
    border: '1px solid #1d293d',
    padding: '20px',
    borderRadius: '12px',
    minWidth: 0,
  },
  statLabel: {
    color: '#9aa9bf',
    margin: '0 0 10px',
    fontSize: '14px',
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
    minWidth: 0,
    boxSizing: 'border-box',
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
    width: '100%',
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
    width: '100%',
    boxSizing: 'border-box',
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
    padding: '10px',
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
    overflowWrap: 'anywhere',
  },
  emptyText: {
    color: '#9aa9bf',
  },
  tableWrapper: {
    width: '100%',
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