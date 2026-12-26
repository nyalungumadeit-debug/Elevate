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
      headers: { Authorization: `Bearer ${token}` },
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
  const requestedId = request.headers.get('x-business-id')?.trim()

  const { data: memberships, error } = await supabase
    .from('business_members')
    .select('business_id')
    .eq('user_id', userId)

  if (error || !memberships?.length) {
    return { error: 'Unable to verify business access.', status: 403 as const }
  }

  if (requestedId) {
    if (!isValidUuid(requestedId)) {
      return { error: 'Invalid business ID.', status: 400 as const }
    }

    const membership = memberships.find(
      item => item.business_id === requestedId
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
    error: 'Please select a business.',
    status: 400 as const,
  }
}

async function authorize(request: NextRequest, id: string) {
  const auth = await authenticate(request)

  if ('error' in auth) {
    return { error: auth.error, status: auth.status }
  }

  const selected = await getSelectedBusiness(
    request,
    auth.supabase,
    auth.user.id
  )

  if ('error' in selected) {
    return { error: selected.error, status: selected.status }
  }

  return {
    supabase: auth.supabase,
    businessId: selected.businessId,
  }
}

// PATCH: Update an expense belonging to the selected business.
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params

    if (!isValidUuid(id)) {
      return NextResponse.json(
        { error: 'Invalid expense ID.' },
        { status: 400 }
      )
    }

    const access = await authorize(request, id)

    if ('error' in access) {
      return NextResponse.json(
        { error: access.error },
        { status: access.status }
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
    const updates: Record<string, unknown> = {}

    if ('description' in input) {
      if (
        typeof input.description !== 'string' ||
        !input.description.trim() ||
        input.description.trim().length > 500
      ) {
        return NextResponse.json(
          { error: 'Invalid expense description.' },
          { status: 400 }
        )
      }

      updates.description = input.description.trim()
    }

    if ('category' in input) {
      if (
        typeof input.category !== 'string' ||
        !input.category.trim() ||
        input.category.trim().length > 100
      ) {
        return NextResponse.json(
          { error: 'Invalid expense category.' },
          { status: 400 }
        )
      }

      updates.category = input.category.trim()
    }

    if ('amount' in input) {
      const amount =
        typeof input.amount === 'number' ||
        (typeof input.amount === 'string' && input.amount.trim() !== '')
          ? Number(input.amount)
          : NaN

      if (
        !Number.isFinite(amount) ||
        amount <= 0 ||
        Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001
      ) {
        return NextResponse.json(
          { error: 'Enter a valid positive amount with no more than two decimal places.' },
          { status: 400 }
        )
      }

      updates.amount = amount
    }

    if ('expense_date' in input) {
      if (
        typeof input.expense_date !== 'string' ||
        !isValidDate(input.expense_date)
      ) {
        return NextResponse.json(
          { error: 'Invalid expense date.' },
          { status: 400 }
        )
      }

      updates.expense_date = input.expense_date
    }

    if ('payment_method' in input) {
      if (
        input.payment_method !== null &&
        typeof input.payment_method !== 'string'
      ) {
        return NextResponse.json(
          { error: 'Invalid payment method.' },
          { status: 400 }
        )
      }

      const method =
        typeof input.payment_method === 'string'
          ? input.payment_method.trim()
          : null

      if (method && method.length > 60) {
        return NextResponse.json(
          { error: 'Payment method is too long.' },
          { status: 400 }
        )
      }

      updates.payment_method = method || null
    }

    if ('notes' in input) {
      if (
        input.notes !== null &&
        typeof input.notes !== 'string'
      ) {
        return NextResponse.json(
          { error: 'Invalid notes.' },
          { status: 400 }
        )
      }

      const notes =
        typeof input.notes === 'string'
          ? input.notes.trim()
          : null

      if (notes && notes.length > 2000) {
        return NextResponse.json(
          { error: 'Notes are too long.' },
          { status: 400 }
        )
      }

      updates.notes = notes || null
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json(
        { error: 'No valid expense fields provided.' },
        { status: 400 }
      )
    }

    const { data: expense, error } = await access.supabase
      .from('expenses')
      .update(updates)
      .eq('id', id)
      .eq('business_id', access.businessId)
      .select()
      .maybeSingle()

    if (error) {
      console.error('Expense update error:', error)

      return NextResponse.json(
        { error: 'Unable to update expense.' },
        { status: 500 }
      )
    }

    if (!expense) {
      return NextResponse.json(
        { error: 'Expense not found in the selected business.' },
        { status: 404 }
      )
    }

    return NextResponse.json({
      message: 'Expense updated successfully.',
      expense,
    })
  } catch (error) {
    console.error('Expense update error:', error)

    return NextResponse.json(
      { error: 'An unexpected error occurred.' },
      { status: 500 }
    )
  }
}

// DELETE: Delete an expense belonging to the selected business.
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params

    if (!isValidUuid(id)) {
      return NextResponse.json(
        { error: 'Invalid expense ID.' },
        { status: 400 }
      )
    }

    const access = await authorize(request, id)

    if ('error' in access) {
      return NextResponse.json(
        { error: access.error },
        { status: access.status }
      )
    }

    const { data: deletedExpense, error } = await access.supabase
      .from('expenses')
      .delete()
      .eq('id', id)
      .eq('business_id', access.businessId)
      .select('id')
      .maybeSingle()

    if (error) {
      console.error('Expense deletion error:', error)

      return NextResponse.json(
        { error: 'Unable to delete expense.' },
        { status: 500 }
      )
    }

    if (!deletedExpense) {
      return NextResponse.json(
        { error: 'Expense not found in the selected business.' },
        { status: 404 }
      )
    }

    return NextResponse.json({
      message: 'Expense deleted successfully.',
    })
  } catch (error) {
    console.error('Expense deletion error:', error)

    return NextResponse.json(
      { error: 'An unexpected error occurred.' },
      { status: 500 }
    )
  }
}