import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

function getSupabaseClient(token: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()

  if (!url || !key) {
    throw new Error('Supabase configuration is missing.')
  }

  return createClient(url, key, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  })
}

function isValidUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false

  const date = new Date(`${value}T00:00:00.000Z`)

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  )
}

async function authenticate(request: NextRequest) {
  const authorization = request.headers.get('authorization')

  if (!authorization?.startsWith('Bearer ')) {
    return { error: 'Authentication required.', status: 401 as const }
  }

  const token = authorization.slice(7).trim()

  if (!token) {
    return { error: 'Authentication required.', status: 401 as const }
  }

  const supabase = getSupabaseClient(token)

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser(token)

  if (error || !user) {
    return { error: 'Authentication failed.', status: 401 as const }
  }

  return { supabase, user }
}

async function getSelectedBusiness(
  request: NextRequest,
  supabase: ReturnType<typeof getSupabaseClient>,
  userId: string
) {
  const requestedBusinessId = request.headers.get('x-business-id')?.trim()

  const { data: memberships, error } = await supabase
    .from('business_members')
    .select('business_id')
    .eq('user_id', userId)

  if (error || !memberships?.length) {
    return { error: 'Unable to verify business access.', status: 403 as const }
  }

  if (requestedBusinessId) {
    if (!isValidUuid(requestedBusinessId)) {
      return { error: 'Invalid business ID.', status: 400 as const }
    }

    const membership = memberships.find(
      item => item.business_id === requestedBusinessId
    )

    if (!membership) {
      return { error: 'You do not have access to this business.', status: 403 as const }
    }

    return { businessId: membership.business_id }
  }

  if (memberships.length === 1) {
    return { businessId: memberships[0].business_id }
  }

  return {
    error: 'Please select a business before continuing.',
    status: 400 as const,
  }
}

// GET: Retrieve expenses for the selected business.
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticate(request)

    if ('error' in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      )
    }

    const selected = await getSelectedBusiness(
      request,
      auth.supabase,
      auth.user.id
    )

    if ('error' in selected) {
      return NextResponse.json(
        { error: selected.error },
        { status: selected.status }
      )
    }

    const { data: expenses, error } = await auth.supabase
      .from('expenses')
      .select('*')
      .eq('business_id', selected.businessId)
      .order('expense_date', { ascending: false })

    if (error) {
      console.error('Expenses fetch error:', error)

      return NextResponse.json(
        { error: 'Unable to retrieve expenses.' },
        { status: 500 }
      )
    }

    const records = expenses || []

    const totalExpenses = records.reduce(
      (sum, expense) => sum + Number(expense.amount || 0),
      0
    )

    return NextResponse.json({
      expenses: records,
      expenseCount: records.length,
      totalExpenses,
    })
  } catch (error) {
    console.error('Expenses API error:', error)

    return NextResponse.json(
      { error: 'An unexpected error occurred.' },
      { status: 500 }
    )
  }
}

// POST: Record an expense for the selected business.
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticate(request)

    if ('error' in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      )
    }

    const selected = await getSelectedBusiness(
      request,
      auth.supabase,
      auth.user.id
    )

    if ('error' in selected) {
      return NextResponse.json(
        { error: selected.error },
        { status: selected.status }
      )
    }

    let body: unknown

    try {
      body = await request.json()
    } catch {
      return NextResponse.json(
        { error: 'Invalid request body.' },
        { status: 400 }
      )
    }

    if (
      typeof body !== 'object' ||
      body === null ||
      Array.isArray(body)
    ) {
      return NextResponse.json(
        { error: 'Invalid request body.' },
        { status: 400 }
      )
    }

    const input = body as Record<string, unknown>

    const description =
      typeof input.description === 'string'
        ? input.description.trim()
        : ''

    const category =
      typeof input.category === 'string'
        ? input.category.trim()
        : ''

    const amount =
      typeof input.amount === 'number' ||
      (typeof input.amount === 'string' && input.amount.trim() !== '')
        ? Number(input.amount)
        : NaN

    const expenseDate =
      typeof input.expense_date === 'string'
        ? input.expense_date.trim()
        : ''

    const paymentMethod =
      input.payment_method === undefined || input.payment_method === null
        ? null
        : typeof input.payment_method === 'string'
          ? input.payment_method.trim()
          : ''

    const notes =
      input.notes === undefined || input.notes === null
        ? null
        : typeof input.notes === 'string'
          ? input.notes.trim()
          : ''

    if (
      !description ||
      description.length > 500 ||
      !category ||
      category.length > 100 ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001 ||
      !isValidDate(expenseDate) ||
      paymentMethod === '' ||
      (paymentMethod && paymentMethod.length > 60) ||
      notes === '' ||
      (notes && notes.length > 2000)
    ) {
      return NextResponse.json(
        { error: 'Please provide valid expense details.' },
        { status: 400 }
      )
    }

    const { data: expense, error } = await auth.supabase
      .from('expenses')
      .insert({
        business_id: selected.businessId,
        description,
        category,
        amount,
        expense_date: expenseDate,
        payment_method: paymentMethod,
        notes,
      })
      .select()
      .single()

    if (error || !expense) {
      console.error('Expense creation error:', error)

      return NextResponse.json(
        { error: 'Unable to record expense.' },
        { status: 500 }
      )
    }

    return NextResponse.json(
      {
        message: 'Expense recorded successfully.',
        expense,
      },
      { status: 201 }
    )
  } catch (error) {
    console.error('Expense creation API error:', error)

    return NextResponse.json(
      { error: 'An unexpected error occurred.' },
      { status: 500 }
    )
  }
}