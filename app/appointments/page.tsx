'use client'

import Sidebar from '../components/Sidebar'
import { useEffect, useState } from 'react'
import type { FormEvent, CSSProperties } from 'react'
import Link from 'next/link'
import { supabase } from '../supabase'
import { useBusiness } from '../components/BusinessContextProvider'
import PhoneNumberInput from '@/app/components/PhoneNumberInput'
import { parsePhoneNumber } from 'libphonenumber-js/max'

type Appointment = {
  id: string
  customer_name: string
  customer_email: string | null
  customer_phone: string
  appointment_date: string
  appointment_time: string
  service: string
  notes: string | null
  status: string
  created_at: string
}

const appointmentStatuses = [
  'Scheduled',
  'Confirmed',
  'Completed',
  'Cancelled',
]

async function getValidAccessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession()

  if (error) {
    throw new Error(error.message)
  }

  if (!data.session) {
    throw new Error('Your session has expired. Please sign in again.')
  }

  const expiresAt = data.session.expires_at

  if (!expiresAt || expiresAt * 1000 <= Date.now() + 60000) {
    const { data: refreshedData, error: refreshError } =
      await supabase.auth.refreshSession()

    if (refreshError || !refreshedData.session) {
      throw new Error('Unable to refresh your session. Please sign in again.')
    }

    return refreshedData.session.access_token
  }

  return data.session.access_token
}

export default function AppointmentsPage() {
  const {
    selectedBusinessId,
    loading: businessLoading,
  } = useBusiness()

  const [customerName, setCustomerName] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [appointmentDate, setAppointmentDate] = useState('')
  const [appointmentTime, setAppointmentTime] = useState('')
  const [service, setService] = useState('')
  const [notes, setNotes] = useState('')

  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [statusError, setStatusError] = useState('')
  const [loading, setLoading] = useState(false)
  const [loadingAppointments, setLoadingAppointments] = useState(true)
  const [updatingAppointmentId, setUpdatingAppointmentId] =
    useState<string | null>(null)

  useEffect(() => {
    let active = true

    async function loadAppointments() {
      if (businessLoading) return

      if (!selectedBusinessId) {
        setAppointments([])
        setError('No business selected. Please select a business first.')
        setLoadingAppointments(false)
        return
      }

      setLoadingAppointments(true)
      setAppointments([])
      setError('')
      setStatusError('')

      try {
        const accessToken = await getValidAccessToken()

        const response = await fetch('/api/appointments', {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'x-business-id': selectedBusinessId,
          },
          cache: 'no-store',
        })

        const result = await response.json()

        if (!response.ok) {
          throw new Error(result.error || 'Unable to load appointments.')
        }

        if (active) {
          setAppointments(result.appointments ?? [])
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load appointments.'
          )
        }
      } finally {
        if (active) {
          setLoadingAppointments(false)
        }
      }
    }

    loadAppointments()

    return () => {
      active = false
    }
  }, [selectedBusinessId, businessLoading])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    setError('')

    if (businessLoading || !selectedBusinessId) {
      setError('Please select a business before creating an appointment.')
      return
    }

    let parsedPhone

    try {
      parsedPhone = parsePhoneNumber(customerPhone, { extract: false })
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
      const businessId = selectedBusinessId
      const accessToken = await getValidAccessToken()

      const response = await fetch('/api/appointments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({
          customer_name: customerName,
          customer_email: customerEmail,
          customer_phone: customerPhone,
          appointment_date: appointmentDate,
          appointment_time: appointmentTime,
          service,
          notes,
        }),
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to save appointment.')
      }

      if (selectedBusinessId === businessId) {
        setAppointments((current) =>
          [...current, result.appointment].sort((a, b) => {
            const first = `${a.appointment_date} ${a.appointment_time}`
            const second = `${b.appointment_date} ${b.appointment_time}`
            return first.localeCompare(second)
          })
        )
      }

      setCustomerName('')
      setCustomerEmail('')
      setCustomerPhone('')
      setAppointmentDate('')
      setAppointmentTime('')
      setService('')
      setNotes('')

      setMessage('Appointment created successfully.')
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Something went wrong.'
      )
    } finally {
      setLoading(false)
    }
  }

  async function handleStatusChange(
    appointmentId: string,
    newStatus: string
  ) {
    setStatusError('')
    setMessage('')

    if (businessLoading || !selectedBusinessId) {
      setStatusError('Please select a business before updating an appointment.')
      return
    }

    setUpdatingAppointmentId(appointmentId)

    try {
      const businessId = selectedBusinessId
      const accessToken = await getValidAccessToken()

      const response = await fetch(
        `/api/appointments/${appointmentId}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
            'x-business-id': businessId,
          },
          body: JSON.stringify({ status: newStatus }),
        }
      )

      const result = await response.json()

      if (!response.ok) {
        throw new Error(
          result.error || 'Unable to update appointment status.'
        )
      }

      if (selectedBusinessId === businessId) {
        setAppointments((current) =>
          current.map((appointment) =>
            appointment.id === appointmentId
              ? result.appointment
              : appointment
          )
        )
      }

      setMessage('Appointment status updated successfully.')
    } catch (err) {
      setStatusError(
        err instanceof Error
          ? err.message
          : 'Unable to update appointment status.'
      )
    } finally {
      setUpdatingAppointmentId(null)
    }
  }

  function formatDate(date: string) {
    return new Date(`${date}T00:00:00`).toLocaleDateString('en-ZA', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
  }

  function formatTime(time: string) {
    return time.slice(0, 5)
  }

  const scheduledCount = appointments.filter(
    (appointment) => appointment.status === 'Scheduled'
  ).length

  const confirmedCount = appointments.filter(
    (appointment) => appointment.status === 'Confirmed'
  ).length

  const completedCount = appointments.filter(
    (appointment) => appointment.status === 'Completed'
  ).length

  return (
    <main style={styles.page}>
      <Sidebar active="/appointments" />

      <section style={styles.content}>
        <header style={styles.header}>
          <Link href="/" style={styles.backLink}>
            ← Back to Dashboard
          </Link>

          <div>
            <h1 style={styles.heading}>Appointments</h1>
            <p style={styles.subtitle}>
              Schedule and manage your customer appointments.
            </p>
          </div>
        </header>

        <div style={styles.stats}>
          <div style={styles.statCard}>
            <p style={styles.statLabel}>Total Appointments</p>
            <h2 style={styles.statNumber}>
              {loadingAppointments ? 'Loading...' : appointments.length}
            </h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Scheduled</p>
            <h2 style={styles.statNumber}>
              {loadingAppointments ? 'Loading...' : scheduledCount}
            </h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Confirmed</p>
            <h2 style={styles.statNumber}>
              {loadingAppointments ? 'Loading...' : confirmedCount}
            </h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Completed</p>
            <h2 style={styles.statNumber}>
              {loadingAppointments ? 'Loading...' : completedCount}
            </h2>
          </div>
        </div>

        <section style={styles.card}>
          <h2 style={styles.cardHeading}>Create an Appointment</h2>

          <form onSubmit={handleSubmit} style={styles.form}>
            <label style={styles.label}>
              Customer Name
              <input
                style={styles.input}
                type="text"
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
                placeholder="Enter customer name"
                required
              />
            </label>

            <label style={styles.label}>
              Email Address
              <input
                style={styles.input}
                type="email"
                value={customerEmail}
                onChange={(event) => setCustomerEmail(event.target.value)}
                placeholder="Enter email address (optional)"
              />
            </label>

            <label style={styles.label}>
              Phone Number
              <PhoneNumberInput
                value={customerPhone}
                onChange={setCustomerPhone}
                required
              />
            </label>

            <div style={styles.formRow}>
              <label style={styles.label}>
                Appointment Date
                <input
                  style={styles.input}
                  type="date"
                  value={appointmentDate}
                  onChange={(event) => setAppointmentDate(event.target.value)}
                  required
                />
              </label>

              <label style={styles.label}>
                Appointment Time
                <input
                  style={styles.input}
                  type="time"
                  value={appointmentTime}
                  onChange={(event) => setAppointmentTime(event.target.value)}
                  required
                />
              </label>
            </div>

            <label style={styles.label}>
              Service
              <input
                style={styles.input}
                type="text"
                value={service}
                onChange={(event) => setService(event.target.value)}
                placeholder="What service is being booked?"
                required
              />
            </label>

            <label style={styles.label}>
              Additional Notes
              <textarea
                style={styles.textarea}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Optional appointment notes"
              />
            </label>

            {message && <p style={styles.success}>{message}</p>}
            {error && <p style={styles.error}>{error}</p>}

            <button
              type="submit"
              disabled={loading || businessLoading || !selectedBusinessId}
              style={{
                ...styles.submitButton,
                opacity: loading || businessLoading ? 0.7 : 1,
              }}
            >
              {loading ? 'Saving Appointment...' : 'Create Appointment'}
            </button>
          </form>
        </section>

        <section style={styles.card}>
          <h2 style={styles.cardHeading}>Appointment Records</h2>

          {statusError && <p style={styles.error}>{statusError}</p>}

          {loadingAppointments ? (
            <p style={styles.emptyText}>Loading appointments...</p>
          ) : appointments.length === 0 ? (
            <p style={styles.emptyText}>
              No appointments found. Create your first appointment above.
            </p>
          ) : (
            <div style={styles.tableWrapper}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Customer</th>
                    <th style={styles.th}>Contact</th>
                    <th style={styles.th}>Date</th>
                    <th style={styles.th}>Time</th>
                    <th style={styles.th}>Service</th>
                    <th style={styles.th}>Notes</th>
                    <th style={styles.th}>Status</th>
                  </tr>
                </thead>

                <tbody>
                  {appointments.map((appointment) => (
                    <tr key={appointment.id}>
                      <td style={styles.td}>
                        {appointment.customer_name}
                      </td>

                      <td style={styles.td}>
                        <div>{appointment.customer_phone}</div>
                        <div style={styles.secondaryText}>
                          {appointment.customer_email || 'No email'}
                        </div>
                      </td>

                      <td style={styles.td}>
                        {formatDate(appointment.appointment_date)}
                      </td>

                      <td style={styles.td}>
                        {formatTime(appointment.appointment_time)}
                      </td>

                      <td style={styles.td}>{appointment.service}</td>

                      <td style={styles.td}>
                        {appointment.notes || 'No notes'}
                      </td>

                      <td style={styles.td}>
                        <select
                          style={styles.statusSelect}
                          value={appointment.status}
                          disabled={
                            updatingAppointmentId === appointment.id
                          }
                          onChange={(event) =>
                            handleStatusChange(
                              appointment.id,
                              event.target.value
                            )
                          }
                        >
                          {appointmentStatuses.map((status) => (
                            <option key={status} value={status}>
                              {status}
                            </option>
                          ))}
                        </select>

                        {updatingAppointmentId === appointment.id && (
                          <p style={styles.updatingText}>Saving...</p>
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
    minWidth: '170px',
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
  formRow: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
    gap: '17px',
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
    colorScheme: 'dark',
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
  secondaryText: {
    color: '#8d9bb1',
    fontSize: '12px',
    marginTop: '5px',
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
    whiteSpace: 'nowrap',
  },
  td: {
    padding: '12px',
    borderBottom: '1px solid #1d293d',
    fontSize: '14px',
    verticalAlign: 'top',
  },
}