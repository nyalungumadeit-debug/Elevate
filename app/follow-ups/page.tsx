'use client'

import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'
import Sidebar from '../components/Sidebar'
import { useBusiness } from '../components/BusinessContextProvider'

type Lead = {
  id: string
  name: string | null
  email: string | null
  phone: string | null
  enquiry: string | null
  status: string | null
  created_at: string
}

type FollowUp = {
  id: string
  lead_id: string
  status: 'Pending' | 'Contacted' | 'Resolved'
  due_at: string
  reminder_sent_at: string | null
  created_at: string
  lead: Lead | Lead[] | null
}

type Stats = {
  totalFollowUps: number
  pendingCount: number
  contactedCount: number
  resolvedCount: number
  overdueCount: number
}

const emptyStats: Stats = {
  totalFollowUps: 0,
  pendingCount: 0,
  contactedCount: 0,
  resolvedCount: 0,
  overdueCount: 0,
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: '100vh',
    display: 'flex',
    background: '#080d19',
    color: '#ffffff',
    fontFamily: 'Arial, sans-serif',
    width: '100%',
  },
  main: {
    flex: 1,
    minWidth: 0,
    padding: '35px',
    boxSizing: 'border-box',
  },
  heading: {
    fontSize: '30px',
    margin: '0 0 8px',
  },
  subtitle: {
    color: '#8d9bb1',
    margin: '0 0 35px',
  },
  statsGrid: {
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
  statValue: {
    fontSize: '30px',
    margin: 0,
  },
  panel: {
    background: '#111a2b',
    border: '1px solid #1d293d',
    borderRadius: '12px',
    padding: '22px',
    minWidth: 0,
    boxSizing: 'border-box',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    minWidth: '850px',
  },
  th: {
    textAlign: 'left',
    padding: '14px 12px',
    color: '#9aa9bf',
    fontSize: '13px',
    borderBottom: '1px solid #1d293d',
    whiteSpace: 'nowrap',
  },
  td: {
    padding: '16px 12px',
    borderBottom: '1px solid #1d293d',
    fontSize: '14px',
    color: '#ffffff',
    verticalAlign: 'middle',
  },
  select: {
    background: '#080d19',
    color: '#ffffff',
    border: '1px solid #1d293d',
    borderRadius: '8px',
    padding: '9px 12px',
    cursor: 'pointer',
    fontFamily: 'Arial, sans-serif',
    maxWidth: '100%',
    boxSizing: 'border-box',
  },
  button: {
    background: '#1d3760',
    color: '#ffffff',
    border: '1px solid #3985ff',
    borderRadius: '8px',
    padding: '11px 18px',
    cursor: 'pointer',
    fontWeight: 700,
    fontFamily: 'Arial, sans-serif',
  },
  message: {
    padding: '30px',
    color: '#8d9bb1',
    textAlign: 'center',
    fontSize: '14px',
  },
}

function getLead(followUp: FollowUp): Lead | null {
  if (Array.isArray(followUp.lead)) {
    return followUp.lead[0] ?? null
  }

  return followUp.lead
}

function formatDate(value: string) {
  return new Date(value).toLocaleString('en-ZA', {
    timeZone: 'Africa/Johannesburg',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function isOverdue(followUp: FollowUp) {
  return (
    followUp.status === 'Pending' &&
    new Date(followUp.due_at).getTime() < Date.now()
  )
}

function StatCard({
  label,
  value,
}: {
  label: string
  value: number
}) {
  return (
    <div style={styles.statCard}>
      <div style={styles.statLabel}>{label}</div>
      <div style={styles.statValue}>{value}</div>
    </div>
  )
}

export default function FollowUpsPage() {
  const { selectedBusinessId, loading: businessLoading } = useBusiness()

  const [followUps, setFollowUps] = useState<FollowUp[]>([])
  const [stats, setStats] = useState<Stats>(emptyStats)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState('')

  const loadFollowUps = useCallback(async (businessId: string) => {
    setLoading(true)
    setError('')

    try {
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession()

      if (sessionError || !sessionData.session) {
        throw new Error('Please sign in to view your follow-ups.')
      }

      const response = await fetch('/api/follow-ups', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${sessionData.session.access_token}`,
          'x-business-id': businessId,
        },
        cache: 'no-store',
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to load follow-ups.')
      }

      setFollowUps(result.followUps ?? [])
      setStats({
        totalFollowUps: result.totalFollowUps ?? 0,
        pendingCount: result.pendingCount ?? 0,
        contactedCount: result.contactedCount ?? 0,
        resolvedCount: result.resolvedCount ?? 0,
        overdueCount: result.overdueCount ?? 0,
      })
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Something went wrong while loading follow-ups.'
      )
      setFollowUps([])
      setStats(emptyStats)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true

    if (businessLoading) {
      return () => {
        active = false
      }
    }

    if (!selectedBusinessId) {
      setFollowUps([])
      setStats(emptyStats)
      setLoading(false)
      setError('Select a business to view its follow-ups.')
      return () => {
        active = false
      }
    }

    setFollowUps([])
    setStats(emptyStats)
    setSuccessMessage('')

    const load = async () => {
      setLoading(true)
      setError('')

      try {
        const { data: sessionData, error: sessionError } =
          await supabase.auth.getSession()

        if (sessionError || !sessionData.session) {
          throw new Error('Please sign in to view your follow-ups.')
        }

        const response = await fetch('/api/follow-ups', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${sessionData.session.access_token}`,
            'x-business-id': selectedBusinessId,
          },
          cache: 'no-store',
        })

        const result = await response.json()

        if (!response.ok) {
          throw new Error(result.error || 'Unable to load follow-ups.')
        }

        if (!active) return

        setFollowUps(result.followUps ?? [])
        setStats({
          totalFollowUps: result.totalFollowUps ?? 0,
          pendingCount: result.pendingCount ?? 0,
          contactedCount: result.contactedCount ?? 0,
          resolvedCount: result.resolvedCount ?? 0,
          overdueCount: result.overdueCount ?? 0,
        })
      } catch (err) {
        if (!active) return

        setError(
          err instanceof Error
            ? err.message
            : 'Something went wrong while loading follow-ups.'
        )
        setFollowUps([])
        setStats(emptyStats)
      } finally {
        if (active) setLoading(false)
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [selectedBusinessId, businessLoading])

  async function updateStatus(id: string, status: FollowUp['status']) {
    const businessId = selectedBusinessId

    if (!businessId) {
      setError('Please select a business first.')
      return
    }

    setUpdatingId(id)
    setError('')
    setSuccessMessage('')

    try {
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession()

      if (sessionError || !sessionData.session) {
        throw new Error('Please sign in again.')
      }

      const response = await fetch('/api/follow-ups', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionData.session.access_token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({ id, status }),
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to update follow-up.')
      }

      setSuccessMessage('Follow-up status updated successfully.')

      if (selectedBusinessId === businessId) {
        await loadFollowUps(businessId)
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to update follow-up.'
      )
    } finally {
      setUpdatingId(null)
    }
  }

  return (
    <div className="followups-page" style={styles.page}>
      <Sidebar active="/follow-ups" />

      <main className="followups-main" style={styles.main}>
        <h1 style={styles.heading}>Follow-ups</h1>

        <p style={styles.subtitle}>
          Track customer follow-ups and keep every lead moving.
        </p>

        <div className="followups-stats" style={styles.statsGrid}>
          <StatCard label="Total Follow-ups" value={stats.totalFollowUps} />
          <StatCard label="Pending" value={stats.pendingCount} />
          <StatCard label="Contacted" value={stats.contactedCount} />
          <StatCard label="Resolved" value={stats.resolvedCount} />
          <StatCard label="Overdue" value={stats.overdueCount} />
        </div>

        <section style={styles.panel}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '15px',
              flexWrap: 'wrap',
              marginBottom: '20px',
            }}
          >
            <h2 style={{ fontSize: '18px', margin: 0 }}>
              Customer Follow-up List
            </h2>

            <button
              type="button"
              style={styles.button}
              onClick={() => {
                if (selectedBusinessId) {
                  void loadFollowUps(selectedBusinessId)
                }
              }}
              disabled={loading || businessLoading || !selectedBusinessId}
            >
              {loading ? 'Loading...' : 'Refresh'}
            </button>
          </div>

          {error && (
            <p style={{ color: '#f87171', marginBottom: '15px' }}>
              {error}
            </p>
          )}

          {successMessage && (
            <p style={{ color: '#4ade80', marginBottom: '15px' }}>
              {successMessage}
            </p>
          )}

          {businessLoading || loading ? (
            <div style={styles.message}>Loading follow-ups...</div>
          ) : followUps.length === 0 ? (
            <div style={styles.message}>
              No follow-ups found yet. New leads will appear here
              automatically.
            </div>
          ) : (
            <>
              <div className="followups-desktop">
                <div style={{ overflowX: 'auto' }}>
                  <table style={styles.table}>
                    <thead>
                      <tr>
                        <th style={styles.th}>Customer</th>
                        <th style={styles.th}>Contact</th>
                        <th style={styles.th}>Enquiry</th>
                        <th style={styles.th}>Due Date</th>
                        <th style={styles.th}>Status</th>
                      </tr>
                    </thead>

                    <tbody>
                      {followUps.map((followUp) => {
                        const lead = getLead(followUp)
                        const overdue = isOverdue(followUp)

                        return (
                          <tr key={followUp.id}>
                            <td style={styles.td}>
                              <strong>{lead?.name || 'Unknown customer'}</strong>
                              {overdue && (
                                <div
                                  style={{
                                    color: '#f87171',
                                    fontSize: '11px',
                                    marginTop: '5px',
                                  }}
                                >
                                  OVERDUE
                                </div>
                              )}
                            </td>

                            <td style={styles.td}>
                              <div>{lead?.phone || 'No phone'}</div>
                              <div
                                style={{
                                  color: '#94a3b8',
                                  marginTop: '5px',
                                }}
                              >
                                {lead?.email || 'No email'}
                              </div>
                            </td>

                            <td style={styles.td}>
                              {lead?.enquiry || 'No enquiry recorded'}
                            </td>

                            <td style={styles.td}>
                              {formatDate(followUp.due_at)}
                            </td>

                            <td style={styles.td}>
                              <select
                                aria-label={`Status for ${lead?.name || 'customer'}`}
                                style={styles.select}
                                value={followUp.status}
                                disabled={updatingId === followUp.id}
                                onChange={(event) =>
                                  void updateStatus(
                                    followUp.id,
                                    event.target.value as FollowUp['status']
                                  )
                                }
                              >
                                <option value="Pending">Pending</option>
                                <option value="Contacted">Contacted</option>
                                <option value="Resolved">Resolved</option>
                              </select>

                              {updatingId === followUp.id && (
                                <div
                                  style={{
                                    color: '#94a3b8',
                                    fontSize: '11px',
                                    marginTop: '5px',
                                  }}
                                >
                                  Updating...
                                </div>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="followups-mobile">
                {followUps.map((followUp) => {
                  const lead = getLead(followUp)
                  const overdue = isOverdue(followUp)

                  return (
                    <article className="followup-card" key={followUp.id}>
                      <div className="followup-card-heading">
                        <strong>
                          {lead?.name || 'Unknown customer'}
                        </strong>

                        {overdue && (
                          <span className="followup-overdue">
                            OVERDUE
                          </span>
                        )}
                      </div>

                      <div className="followup-detail">
                        <span>Phone</span>
                        <strong>{lead?.phone || 'No phone'}</strong>
                      </div>

                      <div className="followup-detail">
                        <span>Email</span>
                        <strong>{lead?.email || 'No email'}</strong>
                      </div>

                      <div className="followup-detail">
                        <span>Enquiry</span>
                        <strong>
                          {lead?.enquiry || 'No enquiry recorded'}
                        </strong>
                      </div>

                      <div className="followup-detail">
                        <span>Due date</span>
                        <strong>{formatDate(followUp.due_at)}</strong>
                      </div>

                      <div className="followup-status">
                        <label htmlFor={`mobile-status-${followUp.id}`}>
                          Follow-up status
                        </label>

                        <select
                          id={`mobile-status-${followUp.id}`}
                          aria-label={`Status for ${lead?.name || 'customer'}`}
                          style={{ ...styles.select, width: '100%' }}
                          value={followUp.status}
                          disabled={updatingId === followUp.id}
                          onChange={(event) =>
                            void updateStatus(
                              followUp.id,
                              event.target.value as FollowUp['status']
                            )
                          }
                        >
                          <option value="Pending">Pending</option>
                          <option value="Contacted">Contacted</option>
                          <option value="Resolved">Resolved</option>
                        </select>

                        {updatingId === followUp.id && (
                          <span className="followup-updating">
                            Updating...
                          </span>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            </>
          )}
        </section>
      </main>

      <style jsx>{`
        .followups-mobile {
          display: none;
        }

        @media (max-width: 700px) {
          .followups-page {
            flex-direction: column !important;
            width: 100% !important;
            min-width: 0 !important;
          }

          .followups-main {
            width: 100% !important;
            max-width: 100% !important;
            flex: 1 1 auto !important;
            min-width: 0 !important;
            box-sizing: border-box !important;
            padding: 20px 14px !important;
          }

          .followups-stats {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
            gap: 10px !important;
            margin-bottom: 24px !important;
          }

          .followups-main :global(h1) {
            font-size: 25px !important;
          }

          .followups-main :global(section) {
            padding: 14px !important;
          }

          .followups-desktop {
            display: none;
          }

          .followups-mobile {
            display: flex;
            flex-direction: column;
            gap: 14px;
            width: 100%;
          }

          .followup-card {
            width: 100%;
            min-width: 0;
            box-sizing: border-box;
            background: #080d19;
            border: 1px solid #1d293d;
            border-radius: 10px;
            padding: 16px;
          }

          .followup-card-heading {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            gap: 10px;
            flex-wrap: wrap;
            font-size: 16px;
            margin-bottom: 14px;
          }

          .followup-overdue {
            color: #f87171;
            font-size: 11px;
            font-weight: 700;
          }

          .followup-detail {
            display: flex;
            flex-direction: column;
            gap: 5px;
            margin-bottom: 13px;
            overflow-wrap: anywhere;
          }

          .followup-detail span,
          .followup-status label {
            color: #94a3b8;
            font-size: 12px;
          }

          .followup-detail strong {
            color: #ffffff;
            font-size: 13px;
            font-weight: 500;
          }

          .followup-status {
            border-top: 1px solid #1d293d;
            padding-top: 14px;
            margin-top: 5px;
          }

          .followup-status label {
            display: block;
            margin-bottom: 8px;
          }

          .followup-updating {
            display: block;
            color: #94a3b8;
            font-size: 11px;
            margin-top: 6px;
          }
        }
      `}</style>
    </div>
  )
}