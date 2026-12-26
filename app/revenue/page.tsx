'use client'

import { useEffect, useMemo, useState } from 'react'
import Sidebar from '../components/Sidebar'
import { supabase } from '../supabase'
import { useBusiness } from '../components/BusinessContextProvider'

type Sale = {
  id: string
  total_amount: number | string
  amount_paid: number | string
  sale_date: string
}

type Expense = {
  id: string
  description: string
  category: string
  amount: number | string
  expense_date: string
}

type Period = '30days' | '12months'

type TrendPoint = {
  key: string
  label: string
  sales: number
  expenses: number
}

export default function RevenueDashboard() {
  const {
    businesses,
    selectedBusinessId,
    loading: businessLoading,
  } = useBusiness()

  const selectedBusiness = businesses.find(
    business => business.id === selectedBusinessId
  )

  const currency = selectedBusiness?.currency || 'USD'

  const [sales, setSales] = useState<Sale[]>([])
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [dataBusinessId, setDataBusinessId] = useState('')
  const [period, setPeriod] = useState<Period>('30days')
  const [currentDate, setCurrentDate] = useState<Date | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [authChecked, setAuthChecked] = useState(false)
  const [error, setError] = useState('')

  const visibleSales =
    dataBusinessId === selectedBusinessId ? sales : []

  const visibleExpenses =
    dataBusinessId === selectedBusinessId ? expenses : []

  // Read the current date in the browser after mounting.
  useEffect(() => {
    setCurrentDate(new Date())
  }, [])

  useEffect(() => {
    let active = true

    async function loadFinancialData() {
      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession()

        if (sessionError || !session) {
          window.location.replace('/login')
          return
        }

        if (active) setAuthChecked(true)

        if (businessLoading) return

        if (!selectedBusinessId) {
          if (active) {
            setSales([])
            setExpenses([])
            setDataBusinessId('')
            setIsLoading(false)
            setError('Please select a business to view its financial data.')
          }
          return
        }

        if (active) {
          setIsLoading(true)
          setError('')
          setSales([])
          setExpenses([])
          setDataBusinessId('')
        }

        const headers = {
          Authorization: `Bearer ${session.access_token}`,
          'x-business-id': selectedBusinessId,
        }

        const [salesResponse, expensesResponse] = await Promise.all([
          fetch('/api/sales', { headers }),
          fetch('/api/expenses', { headers }),
        ])

        const [salesResult, expensesResult] = await Promise.all([
          salesResponse.json(),
          expensesResponse.json(),
        ])

        if (!salesResponse.ok) {
          throw new Error(
            salesResult.error || 'Unable to load sales information.'
          )
        }

        if (!expensesResponse.ok) {
          throw new Error(
            expensesResult.error || 'Unable to load expenses.'
          )
        }

        if (
          !Array.isArray(salesResult.sales) ||
          !Array.isArray(expensesResult.expenses)
        ) {
          throw new Error('The financial APIs returned invalid data.')
        }

        if (active) {
          setSales(salesResult.sales)
          setExpenses(expensesResult.expenses)
          setDataBusinessId(selectedBusinessId)
        }
      } catch (err) {
        console.error('Revenue dashboard loading error:', err)

        if (active) {
          setSales([])
          setExpenses([])
          setDataBusinessId('')
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load financial information.'
          )
        }
      } finally {
        if (active) setIsLoading(false)
      }
    }

    void loadFinancialData()

    return () => {
      active = false
    }
  }, [selectedBusinessId, businessLoading])

  const totalSales = visibleSales.reduce(
    (sum, sale) => sum + Number(sale.total_amount || 0),
    0
  )

  const revenueReceived = visibleSales.reduce(
    (sum, sale) => sum + Number(sale.amount_paid || 0),
    0
  )

  const outstanding = visibleSales.reduce(
    (sum, sale) =>
      sum +
      Math.max(
        0,
        Number(sale.total_amount || 0) -
          Number(sale.amount_paid || 0)
      ),
    0
  )

  const totalExpenses = visibleExpenses.reduce(
    (sum, expense) => sum + Number(expense.amount || 0),
    0
  )

  const cashSurplus = revenueReceived - totalExpenses

  const formatCurrency = (amount: number) => {
    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
      }).format(amount)
    } catch {
      return `${currency} ${amount.toLocaleString()}`
    }
  }

  const trendPoints = useMemo(() => {
    if (!currentDate) return []

    const now = currentDate
    const points: TrendPoint[] = []
    const totals = new Map<
      string,
      { sales: number; expenses: number }
    >()

    if (period === '30days') {
      for (let offset = 29; offset >= 0; offset--) {
        const date = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate() - offset
        )

        const key = [
          date.getFullYear(),
          String(date.getMonth() + 1).padStart(2, '0'),
          String(date.getDate()).padStart(2, '0'),
        ].join('-')

        totals.set(key, { sales: 0, expenses: 0 })

        points.push({
          key,
          label: date.toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'short',
          }),
          sales: 0,
          expenses: 0,
        })
      }
    } else {
      for (let offset = 11; offset >= 0; offset--) {
        const date = new Date(
          now.getFullYear(),
          now.getMonth() - offset,
          1
        )

        const key = [
          date.getFullYear(),
          String(date.getMonth() + 1).padStart(2, '0'),
        ].join('-')

        totals.set(key, { sales: 0, expenses: 0 })

        points.push({
          key,
          label: date.toLocaleDateString(undefined, {
            month: 'short',
            year: '2-digit',
          }),
          sales: 0,
          expenses: 0,
        })
      }
    }

    const getKey = (value: string) =>
      period === '30days' ? value.slice(0, 10) : value.slice(0, 7)

    visibleSales.forEach(sale => {
      if (!sale.sale_date) return
      const entry = totals.get(getKey(sale.sale_date))
      if (entry) entry.sales += Number(sale.total_amount || 0)
    })

    visibleExpenses.forEach(expense => {
      if (!expense.expense_date) return
      const entry = totals.get(getKey(expense.expense_date))
      if (entry) entry.expenses += Number(expense.amount || 0)
    })

    return points.map(point => ({
      ...point,
      ...(totals.get(point.key) || { sales: 0, expenses: 0 }),
    }))
  }, [visibleSales, visibleExpenses, period, currentDate])

  const periodSales = trendPoints.reduce(
    (sum, point) => sum + point.sales,
    0
  )

  const periodExpenses = trendPoints.reduce(
    (sum, point) => sum + point.expenses,
    0
  )

  const chartMaximum = Math.max(
    1,
    ...trendPoints.flatMap(point => [point.sales, point.expenses])
  )

  if (!authChecked) {
    return (
      <main style={styles.loadingPage}>
        <p>Checking your session...</p>
      </main>
    )
  }

  return (
    <main className="revenue-page" style={styles.page}>
      <Sidebar active="/revenue" />

      <section style={styles.content}>
        <header style={styles.header}>
          <div>
            <h1 style={styles.heading}>Revenue Dashboard</h1>
            <p style={styles.subtitle}>
              Financial performance for {selectedBusiness?.name || 'your business'}.
            </p>
            <p style={styles.currencyNote}>
              Reporting currency: {currency}
            </p>
          </div>
        </header>

        {error && <div style={styles.error}>{error}</div>}

        <section style={styles.stats}>
          <div style={styles.statCard}>
            <p style={styles.statLabel}>Total Sales</p>
            <h2 style={styles.statNumber}>
              {isLoading ? 'Loading...' : formatCurrency(totalSales)}
            </h2>
            <p style={styles.statHint}>Value of recorded sales</p>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Revenue Received</p>
            <h2 style={styles.statNumber}>
              {isLoading ? 'Loading...' : formatCurrency(revenueReceived)}
            </h2>
            <p style={styles.statHint}>Payments recorded against sales</p>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Outstanding</p>
            <h2 style={styles.statNumber}>
              {isLoading ? 'Loading...' : formatCurrency(outstanding)}
            </h2>
            <p style={styles.statHint}>Unpaid sales balances</p>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Total Expenses</p>
            <h2 style={styles.statNumber}>
              {isLoading ? 'Loading...' : formatCurrency(totalExpenses)}
            </h2>
            <p style={styles.statHint}>Recorded expenses</p>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Cash Surplus</p>
            <h2
              style={{
                ...styles.statNumber,
                color: cashSurplus < 0 ? '#ff9292' : '#75d6a0',
              }}
            >
              {isLoading ? 'Loading...' : formatCurrency(cashSurplus)}
            </h2>
            <p style={styles.statHint}>
              Revenue received minus recorded expenses
            </p>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Number of Sales</p>
            <h2 style={styles.statNumber}>
              {isLoading ? 'Loading...' : visibleSales.length}
            </h2>
            <p style={styles.statHint}>Recorded sales transactions</p>
          </div>
        </section>

        <section style={styles.panel}>
          <div style={styles.panelHeader}>
            <div>
              <h2 style={styles.sectionHeading}>Financial Trends</h2>
              <p style={styles.sectionSubtitle}>
                Sales recorded compared with expenses recorded by date.
              </p>
            </div>

            <select
              aria-label="Trend period"
              value={period}
              onChange={event =>
                setPeriod(event.target.value as Period)
              }
              style={styles.select}
            >
              <option value="30days">Last 30 days</option>
              <option value="12months">Last 12 months</option>
            </select>
          </div>

          <div style={styles.legend}>
            <span>
              <i style={{ ...styles.legendDot, background: '#3985ff' }} />
              Sales
            </span>
            <span>
              <i style={{ ...styles.legendDot, background: '#75d6a0' }} />
              Expenses
            </span>
          </div>

          {isLoading || !currentDate ? (
            <p style={styles.emptyText}>Loading financial trends...</p>
          ) : (
            <div style={styles.chart}>
              {trendPoints.map(point => (
                <div key={point.key} style={styles.chartRow}>
                  <span style={styles.chartLabel}>{point.label}</span>

                  <div style={styles.bars}>
                    <div style={styles.barTrack}>
                      <div
                        style={{
                          ...styles.bar,
                          background: '#3985ff',
                          width: `${(point.sales / chartMaximum) * 100}%`,
                        }}
                      />
                    </div>
                    <div style={styles.barTrack}>
                      <div
                        style={{
                          ...styles.bar,
                          background: '#75d6a0',
                          width: `${(point.expenses / chartMaximum) * 100}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div style={styles.chartValues}>
                    <span>{formatCurrency(point.sales)}</span>
                    <span>{formatCurrency(point.expenses)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div style={styles.periodSummary}>
            <div>
              <span style={styles.summaryLabel}>Period sales</span>
              <strong>{formatCurrency(periodSales)}</strong>
            </div>
            <div>
              <span style={styles.summaryLabel}>Period expenses</span>
              <strong>{formatCurrency(periodExpenses)}</strong>
            </div>
          </div>
        </section>

        <section style={styles.panel}>
          <h2 style={styles.sectionHeading}>Recent Expenses</h2>
          <p style={styles.sectionSubtitle}>
            Latest expenses recorded for this business.
          </p>

          {isLoading ? (
            <p style={styles.emptyText}>Loading expenses...</p>
          ) : visibleExpenses.length === 0 ? (
            <p style={styles.emptyText}>No expenses have been recorded yet.</p>
          ) : (
            <div style={styles.expenseList}>
              {visibleExpenses.slice(0, 5).map(expense => (
                <div key={expense.id} style={styles.expenseRow}>
                  <div style={styles.expenseDetails}>
                    <strong>{expense.description}</strong>
                    <span>
                      {expense.category} · {expense.expense_date}
                    </span>
                  </div>
                  <strong style={styles.expenseAmount}>
                    {formatCurrency(Number(expense.amount))}
                  </strong>
                </div>
              ))}
            </div>
          )}
        </section>

        <p style={styles.disclaimer}>
          Cash surplus is calculated as recorded payments received minus
          recorded expenses. It is a management figure, not formal net
          profit. Trend charts use sale dates and expense dates. Individual
          payment dates are not currently stored, so the charts do not
          represent the exact dates cash was received.
        </p>
      </section>

      <style jsx>{`
        @media (max-width: 700px) {
          .revenue-page {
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
    color: '#fff',
    fontFamily: 'Arial, sans-serif',
  },
  page: {
    minHeight: '100vh',
    display: 'flex',
    background: '#080d19',
    color: '#fff',
    fontFamily: 'Arial, sans-serif',
  },
  content: {
    flex: 1,
    minWidth: 0,
    padding: '35px',
    boxSizing: 'border-box',
  },
  header: { marginBottom: '30px' },
  heading: { fontSize: '30px', margin: '0 0 8px' },
  subtitle: { color: '#8d9bb1', margin: '0 0 7px' },
  currencyNote: { color: '#71819b', fontSize: '13px', margin: 0 },
  error: {
    background: '#351b25',
    border: '1px solid #713344',
    color: '#ffb8c5',
    padding: '14px 18px',
    borderRadius: '8px',
    marginBottom: '22px',
  },
  stats: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
    gap: '16px',
    marginBottom: '25px',
  },
  statCard: {
    background: '#111a2b',
    border: '1px solid #1d293d',
    padding: '20px',
    borderRadius: '12px',
    minWidth: 0,
    boxSizing: 'border-box',
  },
  statLabel: { color: '#9aa9bf', margin: '0 0 12px', fontSize: '14px' },
  statNumber: {
    fontSize: 'clamp(20px, 2.3vw, 28px)',
    margin: 0,
    overflowWrap: 'anywhere',
  },
  statHint: { color: '#71819b', fontSize: '12px', margin: '10px 0 0' },
  panel: {
    background: '#111a2b',
    border: '1px solid #1d293d',
    borderRadius: '12px',
    padding: '22px',
    marginBottom: '22px',
    minWidth: 0,
  },
  panelHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: '15px',
    flexWrap: 'wrap',
  },
  sectionHeading: { fontSize: '20px', margin: '0 0 7px' },
  sectionSubtitle: { color: '#8d9bb1', margin: '0 0 20px', fontSize: '13px' },
  select: {
    background: '#0d1525',
    color: '#fff',
    border: '1px solid #30476a',
    borderRadius: '7px',
    padding: '10px',
    fontSize: '13px',
  },
  legend: {
    display: 'flex',
    gap: '20px',
    color: '#9aa9bf',
    fontSize: '12px',
    marginBottom: '18px',
  },
  legendDot: {
    display: 'inline-block',
    width: '9px',
    height: '9px',
    borderRadius: '50%',
    marginRight: '7px',
  },
  chart: {
    display: 'flex',
    flexDirection: 'column',
    gap: '13px',
    maxHeight: '430px',
    overflowY: 'auto',
    paddingRight: '5px',
  },
  chartRow: {
    display: 'grid',
    gridTemplateColumns: '65px minmax(80px, 1fr) minmax(120px, 190px)',
    alignItems: 'center',
    gap: '10px',
  },
  chartLabel: { color: '#9aa9bf', fontSize: '11px' },
  bars: { display: 'flex', flexDirection: 'column', gap: '4px' },
  barTrack: {
    height: '7px',
    background: '#202c40',
    borderRadius: '5px',
    overflow: 'hidden',
  },
  bar: { height: '100%', borderRadius: '5px', minWidth: 0 },
  chartValues: {
    display: 'flex',
    flexDirection: 'column',
    gap: '3px',
    color: '#9aa9bf',
    fontSize: '10px',
    textAlign: 'right',
    overflowWrap: 'anywhere',
  },
  periodSummary: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '30px',
    borderTop: '1px solid #26344a',
    marginTop: '20px',
    paddingTop: '17px',
  },
  summaryLabel: {
    display: 'block',
    color: '#8d9bb1',
    fontSize: '12px',
    marginBottom: '5px',
  },
  emptyText: { color: '#8d9bb1', fontSize: '14px' },
  expenseList: { display: 'flex', flexDirection: 'column' },
  expenseRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '15px',
    padding: '14px 0',
    borderBottom: '1px solid #26344a',
  },
  expenseDetails: {
    display: 'flex',
    flexDirection: 'column',
    gap: '5px',
    minWidth: 0,
  },
  expenseAmount: { color: '#fff', whiteSpace: 'nowrap' },
  disclaimer: {
    color: '#71819b',
    fontSize: '12px',
    lineHeight: 1.7,
    margin: '5px 0 25px',
  },
}