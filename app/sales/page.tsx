'use client'

import Sidebar from '../components/Sidebar'
import { useEffect, useState } from 'react'
import type { FormEvent, CSSProperties } from 'react'
import Link from 'next/link'
import { supabase } from '../supabase'
import { useBusiness } from '../components/BusinessContextProvider'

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

type SortOption = 'newest' | 'oldest' | 'status' | 'highest' | 'lowest'

const sortOptions: { value: SortOption; label: string }[] = [
  { value: 'newest', label: 'Newest First' },
  { value: 'oldest', label: 'Oldest First' },
  { value: 'status', label: 'Payment Status' },
  { value: 'highest', label: 'Highest Amount' },
  { value: 'lowest', label: 'Lowest Amount' },
]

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

function getPaymentStatusOrder(status: string) {
  const normalized = status.trim().toLowerCase()

  if (normalized === 'paid' || normalized === 'fully paid') return 0
  if (normalized === 'partially paid' || normalized === 'partial') return 1
  if (normalized === 'unpaid') return 2

  return 3
}

export default function SalesPage() {
  const { selectedBusinessId, loading: businessLoading } = useBusiness()

  const [sales, setSales] = useState<Sale[]>([])
  const [leads, setLeads] = useState<Lead[]>([])
  const [loading, setLoading] = useState(true)
  const [leadsLoading, setLeadsLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [sortBy, setSortBy] = useState<SortOption>('newest')

  const [leadId, setLeadId] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [description, setDescription] = useState('')
  const [totalAmount, setTotalAmount] = useState('')
  const [amountPaid, setAmountPaid] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('EFT')
  const [saleDate, setSaleDate] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [notes, setNotes] = useState('')

  const [paymentAmounts, setPaymentAmounts] = useState<Record<string, string>>({})
  const [paymentMethods, setPaymentMethods] = useState<Record<string, string>>({})
  const [processingPaymentId, setProcessingPaymentId] = useState<string | null>(null)

  const sortedSales = [...sales].sort((a, b) => {
    switch (sortBy) {
      case 'newest':
        return new Date(b.sale_date).getTime() - new Date(a.sale_date).getTime()
      case 'oldest':
        return new Date(a.sale_date).getTime() - new Date(b.sale_date).getTime()
      case 'status':
        return getPaymentStatusOrder(a.payment_status) - getPaymentStatusOrder(b.payment_status)
      case 'highest':
        return Number(b.total_amount) - Number(a.total_amount)
      case 'lowest':
        return Number(a.total_amount) - Number(b.total_amount)
      default:
        return 0
    }
  })

  async function getAccessToken() {
    const { data, error } = await supabase.auth.getSession()

    if (error || !data.session) {
      throw new Error('Please sign in before continuing.')
    }

    return data.session.access_token
  }

  async function loadSales(businessId: string) {
    setLoading(true)
    setError('')

    try {
      const token = await getAccessToken()
      const response = await fetch('/api/sales', {
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      })
      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to load sales.')
      }

      if (selectedBusinessId === businessId) {
        setSales(result.sales ?? [])
      }
    } catch (err) {
      if (selectedBusinessId === businessId) {
        setError(err instanceof Error ? err.message : 'Unable to load sales.')
      }
    } finally {
      if (selectedBusinessId === businessId) {
        setLoading(false)
      }
    }
  }

  async function loadLeads(businessId: string) {
    setLeadsLoading(true)

    try {
      const token = await getAccessToken()
      const response = await fetch('/api/leads', {
        headers: {
          Authorization: `Bearer ${token}`,
          'x-business-id': businessId,
        },
      })
      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to load leads.')
      }

      if (selectedBusinessId === businessId) {
        setLeads(result.leads ?? [])
      }
    } catch (err) {
      if (selectedBusinessId === businessId) {
        setError(err instanceof Error ? err.message : 'Unable to load leads.')
      }
    } finally {
      if (selectedBusinessId === businessId) {
        setLeadsLoading(false)
      }
    }
  }

  useEffect(() => {
    setSaleDate(getLocalDate())
  }, [])

  useEffect(() => {
    if (businessLoading) return

    if (!selectedBusinessId) {
      setSales([])
      setLeads([])
      setLoading(false)
      setLeadsLoading(false)
      return
    }

    setSales([])
    setLeads([])
    setLoading(true)
    setLeadsLoading(true)
    setError('')
    setMessage('')
    setLeadId('')
    setCustomerName('')
    setCustomerEmail('')
    setCustomerPhone('')
    setPaymentAmounts({})
    setPaymentMethods({})
    setProcessingPaymentId(null)

    const businessId = selectedBusinessId

    loadSales(businessId)
    loadLeads(businessId)
  }, [selectedBusinessId, businessLoading])

  function handleLeadSelection(selectedId: string) {
    setLeadId(selectedId)
    if (!selectedId) return

    const selectedLead = leads.find((lead) => lead.id === selectedId)

    if (selectedLead) {
      setCustomerName(selectedLead.name || '')
      setCustomerEmail(selectedLead.email || '')
      setCustomerPhone(selectedLead.phone || '')
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!selectedBusinessId) {
      setError('Please select a business before recording a sale.')
      return
    }

    const businessId = selectedBusinessId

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
          'x-business-id': businessId,
        },
        body: JSON.stringify({
          lead_id: leadId || null,
          customer_name: customerName,
          customer_email: customerEmail || null,
          customer_phone: customerPhone || null,
          description,
          total_amount: Number(totalAmount),
          amount_paid: Number(amountPaid || 0),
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

      if (selectedBusinessId !== businessId) return

      setLeadId('')
      setCustomerName('')
      setCustomerEmail('')
      setCustomerPhone('')
      setDescription('')
      setTotalAmount('')
      setAmountPaid('')
      setPaymentMethod('EFT')
      setSaleDate(getLocalDate())
      setDueDate('')
      setNotes('')

      setMessage('Sale created successfully.')
      await loadSales(businessId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save sale.')
    } finally {
      setSaving(false)
    }
  }

  async function handleRecordPayment(sale: Sale) {
    if (!selectedBusinessId) {
      setError('Please select a business before recording a payment.')
      return
    }

    const businessId = selectedBusinessId

    setError('')
    setMessage('')

    const paymentAmount = Number(paymentAmounts[sale.id])

    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      setError('Enter a valid payment amount greater than zero.')
      return
    }

    const outstanding = Number(sale.total_amount) - Number(sale.amount_paid)

    if (paymentAmount > outstanding) {
      setError(`Payment cannot exceed the outstanding balance of ${formatCurrency(outstanding)}.`)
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
          'x-business-id': businessId,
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

      if (selectedBusinessId !== businessId) return

      setSales((current) =>
        current.map((item) => item.id === sale.id ? result.sale : item)
      )

      setPaymentAmounts((current) => ({ ...current, [sale.id]: '' }))
      setMessage(`Payment of ${formatCurrency(paymentAmount)} recorded for ${sale.customer_name}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record payment.')
    } finally {
      setProcessingPaymentId(null)
    }
  }

  const totalSales = sales.reduce((sum, sale) => sum + Number(sale.total_amount), 0)
  const revenueReceived = sales.reduce((sum, sale) => sum + Number(sale.amount_paid), 0)
  const outstandingAmount = sales.reduce(
    (sum, sale) => sum + Math.max(Number(sale.total_amount) - Number(sale.amount_paid), 0),
    0
  )

  function renderPaymentControls(sale: Sale) {
    const outstanding = Number(sale.total_amount) - Number(sale.amount_paid)

    if (outstanding <= 0) {
      return <span style={styles.success}>Fully paid</span>
    }

    return (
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
            setPaymentAmounts((current) => ({ ...current, [sale.id]: event.target.value }))
          }
        />

        <select
          style={styles.paymentInput}
          value={paymentMethods[sale.id] ?? 'EFT'}
          onChange={(event) =>
            setPaymentMethods((current) => ({ ...current, [sale.id]: event.target.value }))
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
          {processingPaymentId === sale.id ? 'Saving...' : 'Record Payment'}
        </button>
      </div>
    )
  }

  function renderStatus(sale: Sale) {
    const status = sale.payment_status.trim().toLowerCase()
    const isPaid = status === 'paid' || status === 'fully paid'
    const isPartial = status === 'partially paid' || status === 'partial'

    return (
      <span
        style={{
          ...styles.status,
          ...(isPaid ? styles.paidStatus : isPartial ? styles.partialStatus : styles.unpaidStatus),
        }}
      >
        {sale.payment_status}
      </span>
    )
  }

  return (
    <main className="sales-page" style={styles.page}>
      <Sidebar active="/sales" />

      <section className="sales-content" style={styles.content}>
        <header style={styles.header}>
          <Link href="/" style={styles.backLink}>Back to Dashboard</Link>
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
            <h2 style={styles.statNumber}>{loading ? 'Loading...' : formatCurrency(totalSales)}</h2>
          </div>
          <div style={styles.statCard}>
            <p style={styles.statLabel}>Revenue Received</p>
            <h2 style={styles.statNumber}>{loading ? 'Loading...' : formatCurrency(revenueReceived)}</h2>
          </div>
          <div style={styles.statCard}>
            <p style={styles.statLabel}>Outstanding</p>
            <h2 style={styles.statNumber}>{loading ? 'Loading...' : formatCurrency(outstandingAmount)}</h2>
          </div>
          <div style={styles.statCard}>
            <p style={styles.statLabel}>Number of Sales</p>
            <h2 style={styles.statNumber}>{loading ? 'Loading...' : sales.length}</h2>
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
                onChange={(event) => handleLeadSelection(event.target.value)}
                disabled={leadsLoading || !selectedBusinessId}
              >
                <option value="">
                  {leadsLoading ? 'Loading leads...' : 'No linked lead'}
                </option>
                {leads.map((lead) => (
                  <option key={lead.id} value={lead.id}>
                    {lead.name}{lead.email ? ` (${lead.email})` : ''}{` - ${lead.status}`}
                  </option>
                ))}
              </select>
              <span style={styles.helperText}>
                Selecting a lead automatically fills in their contact details.
              </span>
            </label>

            {!leadsLoading && leads.length === 0 && (
              <p style={styles.helperText}>No leads are currently available to link.</p>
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
                  min="0.01"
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
                  placeholder="Leave blank if unpaid"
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
              disabled={saving || businessLoading || !selectedBusinessId}
              style={styles.submitButton}
            >
              {saving ? 'Saving Sale...' : 'Record Sale'}
            </button>
          </form>
        </section>

        <section style={styles.card}>
          <div className="sales-history-header">
            <h2 style={styles.cardHeading}>Sales History</h2>
            <div style={styles.sortArea}>
              <span style={styles.sortTitle}>Sort Sales By</span>
              <div style={styles.sortButtons}>
                {sortOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={sortBy === option.value}
                    onClick={() => setSortBy(option.value)}
                    style={{
                      ...styles.sortButton,
                      ...(sortBy === option.value ? styles.activeSortButton : {}),
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {message && <p style={styles.success}>{message}</p>}
          {error && <p style={styles.error}>{error}</p>}

          {loading || businessLoading ? (
            <p style={styles.emptyText}>Loading sales...</p>
          ) : !selectedBusinessId ? (
            <p style={styles.emptyText}>Select a business to view its sales.</p>
          ) : sales.length === 0 ? (
            <p style={styles.emptyText}>No sales recorded yet. Create your first sale above.</p>
          ) : (
            <>
              <div className="sales-desktop-table" style={styles.tableWrapper}>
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
                    {sortedSales.map((sale) => {
                      const outstanding = Number(sale.total_amount) - Number(sale.amount_paid)
                      return (
                        <tr key={sale.id}>
                          <td style={styles.td}>
                            <strong>{sale.customer_name}</strong>
                            <div style={styles.secondaryText}>
                              {sale.customer_phone || sale.customer_email || ''}
                            </div>
                          </td>
                          <td style={styles.td}>{sale.description}</td>
                          <td style={styles.td}>{formatCurrency(Number(sale.total_amount))}</td>
                          <td style={styles.td}>{formatCurrency(Number(sale.amount_paid))}</td>
                          <td style={styles.td}>{formatCurrency(outstanding)}</td>
                          <td style={styles.td}>{renderStatus(sale)}</td>
                          <td style={styles.td}>{sale.sale_date}</td>
                          <td style={styles.td}>{renderPaymentControls(sale)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <div className="sales-mobile-list">
                {sortedSales.map((sale) => {
                  const outstanding = Number(sale.total_amount) - Number(sale.amount_paid)
                  return (
                    <article className="sales-mobile-card" key={sale.id}>
                      <div className="sales-mobile-heading">
                        <h3>{sale.customer_name}</h3>
                        {renderStatus(sale)}
                      </div>
                      <p className="sales-mobile-description">{sale.description}</p>
                      <div className="sales-mobile-details">
                        <p><strong>Total</strong><span>{formatCurrency(Number(sale.total_amount))}</span></p>
                        <p><strong>Paid</strong><span>{formatCurrency(Number(sale.amount_paid))}</span></p>
                        <p><strong>Outstanding</strong><span>{formatCurrency(outstanding)}</span></p>
                        <p><strong>Sale Date</strong><span>{sale.sale_date}</span></p>
                        {sale.customer_email && <p><strong>Email</strong><span>{sale.customer_email}</span></p>}
                        {sale.customer_phone && <p><strong>Phone</strong><span>{sale.customer_phone}</span></p>}
                      </div>
                      <div className="sales-mobile-payment">
                        <strong>Record Payment</strong>
                        {renderPaymentControls(sale)}
                      </div>
                    </article>
                  )
                })}
              </div>
            </>
          )}
        </section>
      </section>

      <style jsx>{`
        .sales-history-header {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 18px;
          margin-bottom: 22px;
        }

        .sales-history-header h2 {
          margin-bottom: 0 !important;
        }

        .sales-mobile-list {
          display: none;
        }

        @media (max-width: 700px) {
          .sales-page {
            flex-direction: column !important;
            width: 100%;
            min-height: 100vh;
          }

          .sales-content {
            width: 100%;
            min-width: 0;
            box-sizing: border-box;
            padding: 20px 14px !important;
          }

          .sales-desktop-table {
            display: none !important;
          }

          .sales-mobile-list {
            display: grid;
            grid-template-columns: minmax(0, 1fr);
            gap: 14px;
            width: 100%;
          }

          .sales-mobile-card {
            min-width: 0;
            box-sizing: border-box;
            padding: 16px;
            border: 1px solid #293952;
            border-radius: 10px;
            background: #0b1424;
            overflow-wrap: anywhere;
          }

          .sales-mobile-heading {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            flex-wrap: wrap;
            gap: 10px;
          }

          .sales-mobile-heading h3 {
            color: #fff;
            font-size: 17px;
            margin: 0;
          }

          .sales-mobile-description {
            color: #c6d8f5;
            font-size: 14px;
            line-height: 1.5;
            margin: 12px 0;
          }

          .sales-mobile-details {
            display: grid;
            gap: 10px;
            border-top: 1px solid #293952;
            padding-top: 12px;
          }

          .sales-mobile-details p {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            gap: 12px;
            margin: 0;
            font-size: 13px;
            color: #c6d8f5;
          }

          .sales-mobile-details strong {
            color: #9aa9bf;
            flex-shrink: 0;
          }

          .sales-mobile-details span {
            text-align: right;
            overflow-wrap: anywhere;
          }

          .sales-mobile-payment {
            border-top: 1px solid #293952;
            margin-top: 14px;
            padding-top: 14px;
            color: #9aa9bf;
            font-size: 13px;
          }

          .sales-mobile-payment > strong {
            display: block;
            margin-bottom: 10px;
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
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: '16px',
    marginBottom: '30px',
  },
  backLink: {
    color: '#5c9aff',
    textDecoration: 'none',
    fontSize: '14px',
    fontWeight: 600,
  },
  heading: {
    fontSize: '30px',
    margin: '0 0 8px',
  },
  subtitle: {
    color: '#8d9bb1',
    margin: 0,
    lineHeight: 1.5,
  },
  stats: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
    gap: '18px',
    marginBottom: '25px',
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
    margin: '0 0 10px',
  },
  statNumber: {
    fontSize: '23px',
    margin: 0,
    overflowWrap: 'anywhere',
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
    marginBottom: '0',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '17px',
    width: '100%',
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
    minWidth: 0,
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
  tableWrapper: {
    width: '100%',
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
  sortArea: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    width: '100%',
  },
  sortTitle: {
    color: '#9aa9bf',
    fontSize: '13px',
    fontWeight: 600,
  },
  sortButtons: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '9px',
    width: '100%',
  },
  sortButton: {
    padding: '11px 15px',
    background: '#0b1424',
    color: '#c6d8f5',
    border: '1px solid #34445e',
    borderRadius: '7px',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  activeSortButton: {
    background: '#2878ed',
    color: '#ffffff',
    border: '1px solid #5c9aff',
  },
}