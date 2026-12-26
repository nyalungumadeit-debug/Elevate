'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useBusiness } from '../components/BusinessContextProvider'
import Sidebar from '../components/Sidebar'
import { supabase } from '../supabase'

type Expense = {
  id: string
  business_id: string
  description: string
  category: string
  amount: number | string
  expense_date: string
  payment_method: string | null
  notes: string | null
  created_at: string
}

type ExpenseForm = {
  description: string
  category: string
  amount: string
  expense_date: string
  payment_method: string
  notes: string
}

const emptyForm: ExpenseForm = {
  description: '',
  category: '',
  amount: '',
  expense_date: new Date().toISOString().slice(0, 10),
  payment_method: '',
  notes: '',
}

const categories = [
  'Advertising', 'Bank Fees', 'Equipment', 'Insurance',
  'Office Supplies', 'Rent', 'Salaries', 'Software',
  'Travel', 'Utilities', 'Other',
]

const inputClass =
  'w-full rounded-lg border border-[#35445d] bg-[#0d1525] px-3 py-2.5 text-sm text-white placeholder:text-[#71819a] outline-none focus:border-[#3985ff] focus:ring-2 focus:ring-[#3985ff]/20'

const labelClass = 'mb-1.5 block text-sm font-medium text-[#cbd5e1]'

export default function ExpensesPage() {
  const { selectedBusinessId, businesses, loading: businessesLoading } =
    useBusiness()

  const selectedBusiness = businesses.find(
    (business) => business.id === selectedBusinessId
  )

  const currency = selectedBusiness?.currency || 'USD'

  const [expenses, setExpenses] = useState<Expense[]>([])
  const [form, setForm] = useState<ExpenseForm>(emptyForm)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const moneyFormatter = useMemo(() => {
    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
      })
    } catch {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: 'USD',
      })
    }
  }, [currency])

  const totalExpenses = useMemo(
    () => expenses.reduce((total, expense) => total + Number(expense.amount), 0),
    [expenses]
  )

  const getHeaders = useCallback(async () => {
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession()

    if (sessionError) throw sessionError
    if (!session?.access_token) throw new Error('Please sign in again.')

    return {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      'x-business-id': selectedBusinessId,
    }
  }, [selectedBusinessId])

  const loadExpenses = useCallback(async () => {
    if (!selectedBusinessId) {
      setExpenses([])
      setLoading(false)
      return
    }

    setLoading(true)
    setError('')

    try {
      const headers = await getHeaders()
      const response = await fetch('/api/expenses', {
        method: 'GET',
        headers,
        cache: 'no-store',
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to load expenses.')
      }

      setExpenses(Array.isArray(result.expenses) ? result.expenses : [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load expenses.')
    } finally {
      setLoading(false)
    }
  }, [getHeaders, selectedBusinessId])

  useEffect(() => {
    void loadExpenses()
  }, [loadExpenses])

  function updateForm(field: keyof ExpenseForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }))
  }

  function startEditing(expense: Expense) {
    setEditingId(expense.id)
    setForm({
      description: expense.description,
      category: expense.category,
      amount: String(expense.amount),
      expense_date: expense.expense_date,
      payment_method: expense.payment_method || '',
      notes: expense.notes || '',
    })
    setError('')
    setSuccess('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function cancelEditing() {
    setEditingId(null)
    setForm(emptyForm)
    setError('')
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setSuccess('')

    const amount = Number(form.amount)

    if (!form.description.trim()) {
      setError('Enter an expense description.')
      return
    }

    if (!form.category.trim()) {
      setError('Enter an expense category.')
      return
    }

    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter a valid amount greater than zero.')
      return
    }

    if (!/^\d+(\.\d{1,2})?$/.test(form.amount.trim())) {
      setError('Enter an amount with no more than two decimal places.')
      return
    }

    if (!form.expense_date) {
      setError('Choose an expense date.')
      return
    }

    setSaving(true)

    try {
      const headers = await getHeaders()

      const payload = {
        description: form.description.trim(),
        category: form.category.trim(),
        amount,
        expense_date: form.expense_date,
        payment_method: form.payment_method.trim() || null,
        notes: form.notes.trim() || null,
      }

      const isEditing = Boolean(editingId)
      const response = await fetch(
        isEditing ? `/api/expenses/${editingId}` : '/api/expenses',
        {
          method: isEditing ? 'PATCH' : 'POST',
          headers,
          body: JSON.stringify(payload),
        }
      )

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to save the expense.')
      }

      setForm(emptyForm)
      setEditingId(null)
      setSuccess(isEditing ? 'Expense updated.' : 'Expense added.')
      await loadExpenses()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save expense.')
    } finally {
      setSaving(false)
    }
  }

  async function deleteExpense(id: string) {
    if (!window.confirm('Delete this expense? This cannot be undone.')) return

    setError('')
    setSuccess('')
    setDeletingId(id)

    try {
      const headers = await getHeaders()
      const response = await fetch(`/api/expenses/${id}`, {
        method: 'DELETE',
        headers,
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to delete the expense.')
      }

      setExpenses((current) => current.filter((expense) => expense.id !== id))
      if (editingId === id) cancelEditing()
      setSuccess('Expense deleted.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete expense.')
    } finally {
      setDeletingId(null)
    }
  }

  if (businessesLoading) {
    return (
      <main className="min-h-screen bg-[#080d19] p-6 text-white">
        <p className="text-sm text-[#9aa9bf]">Loading your business...</p>
      </main>
    )
  }

  if (!selectedBusinessId) {
    return (
      <main className="min-h-screen bg-[#080d19] p-6 text-white">
        <h1 className="text-2xl font-semibold">Expenses</h1>
        <p className="mt-2 text-sm text-[#9aa9bf]">
          Select a business to manage its expenses.
        </p>
      </main>
    )
  }

  return (
    <div className="min-h-screen bg-[#080d19] text-white md:flex">
      <Sidebar active="/expenses" />

      <main className="min-w-0 flex-1 space-y-6 p-4 sm:p-6">
        <div>
          <h1 className="text-2xl font-bold text-white">Expenses</h1>
          <p className="mt-1 text-sm text-[#9aa9bf]">
            Record and manage expenses for {selectedBusiness?.name || 'your business'}.
            All amounts are shown in {currency}.
          </p>
        </div>

        <section className="rounded-xl border border-[#1d293d] bg-[#111a2b] p-5 shadow-sm">
          <p className="text-sm font-medium text-[#9aa9bf]">
            Total recorded expenses
          </p>
          <p className="mt-2 text-3xl font-bold text-white">
            {moneyFormatter.format(totalExpenses)}
          </p>
          <p className="mt-1 text-sm text-[#8d9bb1]">
            {expenses.length} {expenses.length === 1 ? 'expense' : 'expenses'} recorded
          </p>
        </section>

        <section className="rounded-xl border border-[#1d293d] bg-[#111a2b] p-5 shadow-sm">
          <h2 className="mb-4 text-lg font-semibold text-white">
            {editingId ? 'Edit expense' : 'Add an expense'}
          </h2>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="description" className={labelClass}>
                  Description
                </label>
                <input
                  id="description"
                  value={form.description}
                  onChange={(event) => updateForm('description', event.target.value)}
                  maxLength={500}
                  required
                  placeholder="e.g. Monthly internet subscription"
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="category" className={labelClass}>
                  Category
                </label>
                <input
                  id="category"
                  list="expense-categories"
                  value={form.category}
                  onChange={(event) => updateForm('category', event.target.value)}
                  maxLength={100}
                  required
                  placeholder="Choose or enter a category"
                  className={inputClass}
                />
                <datalist id="expense-categories">
                  {categories.map((category) => (
                    <option key={category} value={category} />
                  ))}
                </datalist>
              </div>

              <div>
                <label htmlFor="amount" className={labelClass}>
                  Amount ({currency})
                </label>
                <input
                  id="amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={form.amount}
                  onChange={(event) => updateForm('amount', event.target.value)}
                  required
                  placeholder="0.00"
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="expense-date" className={labelClass}>
                  Expense date
                </label>
                <input
                  id="expense-date"
                  type="date"
                  value={form.expense_date}
                  onChange={(event) => updateForm('expense_date', event.target.value)}
                  required
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="payment-method" className={labelClass}>
                  Payment method <span className="font-normal text-[#8d9bb1]">(optional)</span>
                </label>
                <select
                  id="payment-method"
                  value={form.payment_method}
                  onChange={(event) => updateForm('payment_method', event.target.value)}
                  className={inputClass}
                >
                  <option value="">Not specified</option>
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Card">Card</option>
                  <option value="Direct Debit">Direct Debit</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div>
                <label htmlFor="notes" className={labelClass}>
                  Notes <span className="font-normal text-[#8d9bb1]">(optional)</span>
                </label>
                <input
                  id="notes"
                  value={form.notes}
                  onChange={(event) => updateForm('notes', event.target.value)}
                  maxLength={2000}
                  placeholder="Additional details"
                  className={inputClass}
                />
              </div>
            </div>

            {error && (
              <p role="alert" className="rounded-lg border border-red-900 bg-red-950/50 p-3 text-sm text-red-300">
                {error}
              </p>
            )}

            {success && (
              <p role="status" className="rounded-lg border border-green-900 bg-green-950/40 p-3 text-sm text-green-300">
                {success}
              </p>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg border border-[#31558b] bg-[#1d3760] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#26477a] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? 'Saving...' : editingId ? 'Save changes' : 'Add expense'}
              </button>

              {editingId && (
                <button
                  type="button"
                  onClick={cancelEditing}
                  disabled={saving}
                  className="rounded-lg border border-[#35445d] bg-[#0d1525] px-5 py-2.5 text-sm font-medium text-[#cbd5e1] hover:bg-[#17243a]"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        </section>

        <section className="overflow-hidden rounded-xl border border-[#1d293d] bg-[#111a2b] shadow-sm">
          <div className="border-b border-[#1d293d] px-5 py-4">
            <h2 className="text-lg font-semibold text-white">Expense records</h2>
          </div>

          {loading ? (
            <p className="p-5 text-sm text-[#9aa9bf]">Loading expenses...</p>
          ) : expenses.length === 0 ? (
            <p className="p-5 text-sm text-[#9aa9bf]">
              No expenses have been recorded for this business yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="bg-[#0d1525] text-xs uppercase text-[#9aa9bf]">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Description</th>
                    <th className="px-5 py-3 font-semibold">Category</th>
                    <th className="px-5 py-3 font-semibold">Date</th>
                    <th className="px-5 py-3 font-semibold">Payment method</th>
                    <th className="px-5 py-3 text-right font-semibold">Amount</th>
                    <th className="px-5 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1d293d]">
                  {expenses.map((expense) => (
                    <tr key={expense.id} className="hover:bg-[#17243a]">
                      <td className="px-5 py-4">
                        <p className="font-medium text-white">{expense.description}</p>
                        {expense.notes && (
                          <p className="mt-1 max-w-xs truncate text-xs text-[#8d9bb1]">
                            {expense.notes}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-4 text-[#cbd5e1]">{expense.category}</td>
                      <td className="px-5 py-4 text-[#cbd5e1]">{expense.expense_date}</td>
                      <td className="px-5 py-4 text-[#cbd5e1]">
                        {expense.payment_method || 'Not specified'}
                      </td>
                      <td className="px-5 py-4 text-right text-sm font-normal text-[#cbd5e1]">
                        {moneyFormatter.format(Number(expense.amount))}
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-3">
                          <button
                            type="button"
                            onClick={() => startEditing(expense)}
                            className="font-medium text-[#60a5fa] hover:text-[#93c5fd]"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteExpense(expense.id)}
                            disabled={deletingId === expense.id}
                            className="font-medium text-red-400 hover:text-red-300 disabled:opacity-50"
                          >
                            {deletingId === expense.id ? 'Deleting...' : 'Delete'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-[#1d293d] bg-[#0d1525]">
                  <tr>
                    <td colSpan={4} className="px-5 py-4 text-right font-semibold text-[#cbd5e1]">
                      Total expenses
                    </td>
                    <td className="px-5 py-4 text-right text-sm font-normal text-[#cbd5e1]">
                      {moneyFormatter.format(totalExpenses)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}