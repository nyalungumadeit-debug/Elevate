'use client'
import Sidebar from '../components/Sidebar'

import { useEffect, useState } from 'react'
import type { FormEvent, CSSProperties } from 'react'
import Link from 'next/link'
import { supabase } from '../supabase'

type Sale = {
  id: string
  lead_id?: string | null
  customer_name: string
  customer_email: string | null
  customer_phone: string | null
  description: string
  total_amount: number
  amount_paid: number
  payment_status: string
  payment_method: string | null
  sale_date: string
  due_date: string | null
  notes: string | null
}

type Lead = {
  id: string
  name: string
  email: string | null
  phone: string | null
  status: string
}

function getLocalDate() {
  const now = new Date()
  const localDate = new Date(
    now.getTime() - now.getTimezoneOffset() * 60000
  )
  return localDate.toISOString().slice(0, 10)
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat('en-ZA', {
    style: 'currency',
    currency: 'ZAR',
    minimumFractionDigits: 2,
  }).format(amount)
}

export default function SalesPage() {
  const [sales, setSales] = useState<Sale[]>([])
  const [leads, setLeads] = useState<Lead[]>([])
  const [loading, setLoading] = useState(true)
  const [leadsLoading, setLeadsLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const [leadId, setLeadId] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [description, setDescription] = useState('')
  const [totalAmount, setTotalAmount] = useState('')
  const [amountPaid, setAmountPaid] = useState('0')
  const [paymentMethod, setPaymentMethod] = useState('EFT')
  const [saleDate, setSaleDate] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [notes, setNotes] = useState('')

  const [paymentAmounts, setPaymentAmounts] = useState<
    Record<string, string>
  >({})
  const [paymentMethods, setPaymentMethods] = useState<
    Record<string, string>
  >({})
  const [processingPaymentId, setProcessingPaymentId] = useState<
    string | null
  >(null)

  async function getAccessToken() {
    const { data, error } = await supabase.auth.getSession()

    if (error || !data.session) {
      throw new Error('Please sign in before continuing.')
    }

    return data.session.access_token
  }

  async function loadSales() {
    setLoading(true)
    setError('')

    try {
      const token = await getAccessToken()

      const response = await fetch('/api/sales', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to load sales.')
      }

      setSales(result.sales ?? [])
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load sales.'
      )
    } finally {
      setLoading(false)
    }
  }

  async function loadLeads() {
    setLeadsLoading(true)

    try {
      const token = await getAccessToken()

      const response = await fetch('/api/leads', {
        headers: {
          Authorization: `Bearer ${token}`,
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
    } finally {
      setLeadsLoading(false)
    }
  }

  useEffect(() => {
    setSaleDate(getLocalDate())
    loadSales()
    loadLeads()
  }, [])

  function handleLeadSelection(selectedId: string) {
    setLeadId(selectedId)

    if (!selectedId) return

    const selectedLead = leads.find(
      (lead) => lead.id === selectedId
    )

    if (selectedLead) {
      setCustomerName(selectedLead.name || '')
      setCustomerEmail(selectedLead.email || '')
      setCustomerPhone(selectedLead.phone || '')
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')

    try {
      const token = await getAccessToken()

      const response = await fetch('/api/sales', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          lead_id: leadId || null,
          customer_name: customerName,
          customer_email: customerEmail || null,
          customer_phone: customerPhone || null,
          description,
          total_amount: Number(totalAmount),
          amount_paid: Number(amountPaid),
          payment_method: paymentMethod,
          sale_date: saleDate,
          due_date: dueDate || null,
          notes: notes || null,
        }),
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to save sale.')
      }

      setLeadId('')
      setCustomerName('')
      setCustomerEmail('')
      setCustomerPhone('')
      setDescription('')
      setTotalAmount('')
      setAmountPaid('0')
      setPaymentMethod('EFT')
      setSaleDate(getLocalDate())
      setDueDate('')
      setNotes('')

      setMessage('Sale created successfully.')
      await loadSales()
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save sale.'
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleRecordPayment(sale: Sale) {
    setError('')
    setMessage('')

    const paymentAmount = Number(paymentAmounts[sale.id])

    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      setError('Enter a valid payment amount greater than zero.')
      return
    }

    const outstanding =
      Number(sale.total_amount) - Number(sale.amount_paid)

    if (paymentAmount > outstanding) {
      setError(
        `Payment cannot exceed the outstanding balance of ${formatCurrency(outstanding)}.`
      )
      return
    }

    setProcessingPaymentId(sale.id)

    try {
      const token = await getAccessToken()

      const response = await fetch(`/api/sales/${sale.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          payment_amount: paymentAmount,
          payment_method: paymentMethods[sale.id] || 'EFT',
        }),
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to record payment.')
      }

      setSales((current) =>
        current.map((item) =>
          item.id === sale.id ? result.sale : item
        )
      )

      setPaymentAmounts((current) => ({
        ...current,
        [sale.id]: '',
      }))

      setMessage(
        `Payment of ${formatCurrency(paymentAmount)} recorded for ${sale.customer_name}.`
      )
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to record payment.'
      )
    } finally {
      setProcessingPaymentId(null)
    }
  }

  const totalSales = sales.reduce(
    (sum, sale) => sum + Number(sale.total_amount),
    0
  )

  const revenueReceived = sales.reduce(
    (sum, sale) => sum + Number(sale.amount_paid),
    0
  )

  const outstandingAmount = sales.reduce(
    (sum, sale) =>
      sum +
      Math.max(
        Number(sale.total_amount) - Number(sale.amount_paid),
        0
      ),
    0
  )

  return (
    <main style={styles.page}>
      <Sidebar active="/sales" />

      <section style={styles.content}>
        <header style={styles.header}>
          <div>
            <h1 style={styles.heading}>Sales Management</h1>
            <p style={styles.subtitle}>
              Record sales, track payments and manage outstanding balances.
            </p>
          </div>
        </header>

        <div style={styles.stats}>
          <div style={styles.statCard}>
            <p style={styles.statLabel}>Total Sales</p>
            <h2 style={styles.statNumber}>
              {loading ? 'â€”' : formatCurrency(totalSales)}
            </h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Revenue Received</p>
            <h2 style={styles.statNumber}>
              {loading ? 'â€”' : formatCurrency(revenueReceived)}
            </h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Outstanding</p>
            <h2 style={styles.statNumber}>
              {loading ? 'â€”' : formatCurrency(outstandingAmount)}
            </h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Number of Sales</p>
            <h2 style={styles.statNumber}>
              {loading ? 'â€”' : sales.length}
            </h2>
          </div>
        </div>

        <section style={styles.card}>
          <h2 style={styles.cardHeading}>Record a New Sale</h2>

          <form onSubmit={handleSubmit} style={styles.form}>
            <label style={styles.label}>
              Link to Existing Lead (Optional)
              <select
                style={styles.input}
                value={leadId}
                onChange={(event) =>
                  handleLeadSelection(event.target.value)
                }
              >
                <option value="">
                  {leadsLoading
                    ? 'Loading leads...'
                    : 'No linked lead'}
                </option>

                {leads.map((lead) => (
                  <option key={lead.id} value={lead.id}>
                    {lead.name}
                    {lead.email ? ` (${lead.email})` : ''}
                    {` - ${lead.status}`}
                  </option>
                ))}
              </select>

              <span style={styles.helperText}>
                Selecting a lead automatically fills in their contact details.
              </span>
            </label>

            {!leadsLoading && leads.length === 0 && (
              <p style={styles.helperText}>
                No leads are currently available to link.
              </p>
            )}

            <label style={styles.label}>
              Customer Name
              <input
                style={styles.input}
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
                placeholder="Optional email address"
              />
            </label>

            <label style={styles.label}>
              Phone Number
              <input
                style={styles.input}
                value={customerPhone}
                onChange={(event) => setCustomerPhone(event.target.value)}
                placeholder="Optional phone number"
              />
            </label>

            <label style={styles.label}>
              Service / Sale Description
              <input
                style={styles.input}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Describe the sale"
                required
              />
            </label>

            <div style={styles.formRow}>
              <label style={styles.label}>
                Total Sale Amount (R)
                <input
                  style={styles.input}
                  type="number"
                  min="0"
                  step="0.01"
                  value={totalAmount}
                  onChange={(event) => setTotalAmount(event.target.value)}
                  required
                />
              </label>

              <label style={styles.label}>
                Amount Already Paid (R)
                <input
                  style={styles.input}
                  type="number"
                  min="0"
                  step="0.01"
                  value={amountPaid}
                  onChange={(event) => setAmountPaid(event.target.value)}
                  required
                />
              </label>
            </div>

            <label style={styles.label}>
              Payment Method
              <select
                style={styles.input}
                value={paymentMethod}
                onChange={(event) => setPaymentMethod(event.target.value)}
              >
                <option value="EFT">EFT</option>
                <option value="Cash">Cash</option>
                <option value="Card">Card</option>
                <option value="Other">Other</option>
              </select>
            </label>

            <div style={styles.formRow}>
              <label style={styles.label}>
                Sale Date
                <input
                  style={styles.input}
                  type="date"
                  value={saleDate}
                  onChange={(event) => setSaleDate(event.target.value)}
                  required
                />
              </label>

              <label style={styles.label}>
                Due Date
                <input
                  style={styles.input}
                  type="date"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                />
              </label>
            </div>

            <label style={styles.label}>
              Notes
              <textarea
                style={styles.textarea}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Optional notes"
              />
            </label>

            <button
              type="submit"
              disabled={saving}
              style={styles.submitButton}
            >
              {saving ? 'Saving Sale...' : 'Record Sale'}
            </button>
          </form>
        </section>

        <section style={styles.card}>
          <h2 style={styles.cardHeading}>Sales History</h2>

          {message && <p style={styles.success}>{message}</p>}
          {error && <p style={styles.error}>{error}</p>}

          {loading ? (
            <p style={styles.emptyText}>Loading sales...</p>
          ) : sales.length === 0 ? (
            <p style={styles.emptyText}>
              No sales recorded yet. Create your first sale above.
            </p>
          ) : (
            <div style={styles.tableWrapper}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Customer</th>
                    <th style={styles.th}>Description</th>
                    <th style={styles.th}>Total</th>
                    <th style={styles.th}>Paid</th>
                    <th style={styles.th}>Outstanding</th>
                    <th style={styles.th}>Status</th>
                    <th style={styles.th}>Date</th>
                    <th style={styles.th}>Record Payment</th>
                  </tr>
                </thead>

                <tbody>
                  {sales.map((sale) => {
                    const outstanding =
                      Number(sale.total_amount) - Number(sale.amount_paid)

                    return (
                      <tr key={sale.id}>
                        <td style={styles.td}>
                          <strong>{sale.customer_name}</strong>
                          <div style={styles.secondaryText}>
                            {sale.customer_phone || sale.customer_email || ''}
                          </div>
                        </td>

                        <td style={styles.td}>{sale.description}</td>

                        <td style={styles.td}>
                          {formatCurrency(Number(sale.total_amount))}
                        </td>

                        <td style={styles.td}>
                          {formatCurrency(Number(sale.amount_paid))}
                        </td>

                        <td style={styles.td}>
                          {formatCurrency(outstanding)}
                        </td>

                        <td style={styles.td}>
                          <span
                            style={{
                              ...styles.status,
                              ...(sale.payment_status === 'Paid'
                                ? styles.paidStatus
                                : sale.payment_status === 'Partially Paid'
                                  ? styles.partialStatus
                                  : styles.unpaidStatus),
                            }}
                          >
                            {sale.payment_status}
                          </span>
                        </td>

                        <td style={styles.td}>{sale.sale_date}</td>

                        <td style={styles.td}>
                          {outstanding <= 0 ? (
                            <span style={styles.success}>Fully paid</span>
                          ) : (
                            <div style={styles.paymentBox}>
                              <input
                                style={styles.paymentInput}
                                type="number"
                                min="0.01"
                                max={outstanding}
                                step="0.01"
                                placeholder="Amount (R)"
                                value={paymentAmounts[sale.id] ?? ''}
                                onChange={(event) =>
                                  setPaymentAmounts((current) => ({
                                    ...current,
                                    [sale.id]: event.target.value,
                                  }))
                                }
                              />

                              <select
                                style={styles.paymentInput}
                                value={paymentMethods[sale.id] ?? 'EFT'}
                                onChange={(event) =>
                                  setPaymentMethods((current) => ({
                                    ...current,
                                    [sale.id]: event.target.value,
                                  }))
                                }
                              >
                                <option value="EFT">EFT</option>
                                <option value="Cash">Cash</option>
                                <option value="Card">Card</option>
                                <option value="Other">Other</option>
                              </select>

                              <button
                                type="button"
                                style={styles.paymentButton}
                                disabled={processingPaymentId === sale.id}
                                onClick={() => handleRecordPayment(sale)}
                              >
                                {processingPaymentId === sale.id
                                  ? 'Saving...'
                                  : 'Record Payment'}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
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
    justifyContent: 'space-between',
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
    fontSize: '23px',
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
  helperText: {
    color: '#8d9bb1',
    fontSize: '12px',
    fontWeight: 400,
    margin: 0,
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
  tableWrapper: {
    overflowX: 'auto',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    textAlign: 'left',
    minWidth: '1050px',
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
  secondaryText: {
    color: '#8d9bb1',
    fontSize: '12px',
    marginTop: '5px',
  },
  paymentBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: '7px',
    minWidth: '135px',
  },
  paymentInput: {
    padding: '9px',
    background: '#0b1424',
    color: '#ffffff',
    border: '1px solid #34445e',
    borderRadius: '6px',
    fontSize: '13px',
    width: '100%',
    boxSizing: 'border-box',
    colorScheme: 'dark',
  },
  paymentButton: {
    padding: '10px',
    background: '#2878ed',
    color: '#ffffff',
    border: 'none',
    borderRadius: '6px',
    fontSize: '12px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  status: {
    display: 'inline-block',
    padding: '6px 9px',
    borderRadius: '6px',
    fontSize: '12px',
    whiteSpace: 'nowrap',
  },
  paidStatus: {
    background: '#123d30',
    color: '#4ade80',
  },
  partialStatus: {
    background: '#493719',
    color: '#fbbf24',
  },
  unpaidStatus: {
    background: '#472329',
    color: '#f87171',
  },
  success: {
    color: '#4ade80',
    margin: '0 0 12px',
    fontSize: '13px',
  },
  error: {
    color: '#f87171',
    margin: '0 0 12px',
  },
  emptyText: {
    color: '#9aa9bf',
  },
}
