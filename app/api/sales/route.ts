import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

function getSupabaseClient(token: string) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()

  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Supabase configuration is missing.')
  }

  return createClient(supabaseUrl, supabaseKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  })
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
  const requestedBusinessId = request.headers.get('x-business-id')

  const { data: memberships, error } = await supabase
    .from('business_members')
    .select('business_id')
    .eq('user_id', userId)

  if (error || !memberships?.length) {
    return { error: 'No business membership found.', status: 403 as const }
  }

  if (requestedBusinessId) {
    const membership = memberships.find(
      (item) => item.business_id === requestedBusinessId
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

function isValidUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false
  }

  const date = new Date(`${value}T00:00:00.000Z`)

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  )
}

function isOptionalString(value: unknown): value is string | null | undefined {
  return value === undefined || value === null || typeof value === 'string'
}

// GET: Retrieve sales and calculate revenue figures for the selected business.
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

    const { data: sales, error } = await auth.supabase
      .from('sales')
      .select('*')
      .eq('business_id', selected.businessId)
      .order('sale_date', { ascending: false })

    if (error) {
      console.error('Sales fetch error:', error)

      return NextResponse.json(
        { error: 'Unable to retrieve sales.' },
        { status: 500 }
      )
    }

    const records = sales || []

    const totalSales = records.reduce(
      (sum, sale) => sum + Number(sale.total_amount || 0),
      0
    )

    const revenueReceived = records.reduce(
      (sum, sale) => sum + Number(sale.amount_paid || 0),
      0
    )

    const outstandingAmount = records.reduce(
      (sum, sale) =>
        sum +
        Math.max(
          0,
          Number(sale.total_amount || 0) -
            Number(sale.amount_paid || 0)
        ),
      0
    )

    return NextResponse.json({
      sales: records,
      salesCount: records.length,
      totalSales,
      revenueReceived,
      outstandingAmount,
    })
  } catch (error) {
    console.error('Sales API error:', error)

    return NextResponse.json(
      { error: 'An unexpected error occurred.' },
      { status: 500 }
    )
  }
}

// POST: Create a sale, convert its linked lead,
// and resolve its follow-up in one database transaction.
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

    const {
      appointment_id,
      lead_id,
      customer_name,
      customer_email,
      customer_phone,
      description,
      total_amount,
      amount_paid = 0,
      payment_method,
      sale_date,
      due_date,
      notes,
    } = input

    const total = Number(total_amount)
    const paid = Number(amount_paid)

    const name =
      typeof customer_name === 'string' ? customer_name.trim() : ''

    const saleDescription =
      typeof description === 'string' ? description.trim() : ''

    if (
      !name ||
      name.length > 120 ||
      !saleDescription ||
      saleDescription.length > 5000 ||
      (typeof total_amount !== 'number' &&
        typeof total_amount !== 'string') ||
      (typeof amount_paid !== 'number' &&
        typeof amount_paid !== 'string') ||
      (typeof total_amount === 'string' && !total_amount.trim()) ||
      (typeof amount_paid === 'string' && !amount_paid.trim()) ||
      !Number.isFinite(total) ||
      !Number.isFinite(paid) ||
      total < 0 ||
      paid < 0 ||
      paid > total
    ) {
      return NextResponse.json(
        {
          error: 'Please provide valid sale details and payment amounts.',
        },
        { status: 400 }
      )
    }

    if (
      !isOptionalString(customer_email) ||
      !isOptionalString(customer_phone) ||
      !isOptionalString(payment_method) ||
      !isOptionalString(notes) ||
      !isOptionalString(sale_date) ||
      !isOptionalString(due_date)
    ) {
      return NextResponse.json(
        { error: 'One or more sale fields have an invalid format.' },
        { status: 400 }
      )
    }

    const email = customer_email?.trim() || null
    const phone = customer_phone?.trim() || null
    const method = payment_method?.trim() || null
    const saleNotes = notes?.trim() || null
    const saleDate = sale_date?.trim() || null
    const dueDate = due_date?.trim() || null

    if (
      (email && (
        email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      )) ||
      (phone && phone.length > 40) ||
      (method && method.length > 60) ||
      (saleNotes && saleNotes.length > 2000)
    ) {
      return NextResponse.json(
        { error: 'One or more sale fields exceed the allowed limits or are invalid.' },
        { status: 400 }
      )
    }

    if (
      (appointment_id !== undefined &&
        appointment_id !== null &&
        appointment_id !== '' &&
        (typeof appointment_id !== 'string' ||
          !isValidUuid(appointment_id))) ||
      (lead_id !== undefined &&
        lead_id !== null &&
        lead_id !== '' &&
        (typeof lead_id !== 'string' ||
          !isValidUuid(lead_id)))
    ) {
      return NextResponse.json(
        { error: 'The selected lead or appointment is invalid.' },
        { status: 400 }
      )
    }

    if (
      (saleDate && !isValidDate(saleDate)) ||
      (dueDate && !isValidDate(dueDate))
    ) {
      return NextResponse.json(
        { error: 'Please provide valid sale and due dates.' },
        { status: 400 }
      )
    }

    // The database function must verify business membership
    // and ensure linked records belong to this same business.
    const { data, error } = await auth.supabase.rpc(
      'create_sale_with_lead_conversion',
      {
        p_sale: {
          business_id: selected.businessId,
          appointment_id: appointment_id || null,
          lead_id: lead_id || null,
          customer_name: name,
          customer_email: email,
          customer_phone: phone,
          description: saleDescription,
          total_amount: total,
          amount_paid: paid,
          payment_method: method,
          sale_date: saleDate,
          due_date: dueDate,
          notes: saleNotes,
        },
      }
    )

    if (error || !data?.sale) {
      console.error('Atomic sale creation error:', error)

      const ownershipError =
        error?.message?.includes('not found or not owned') ||
        error?.message?.includes('not found or not in this business') ||
        error?.message?.includes('invalid input syntax')

      return NextResponse.json(
        {
          error: ownershipError
            ? 'The selected lead or appointment is invalid for this business.'
            : 'Unable to create sale. No sale was saved.',
        },
        { status: ownershipError ? 400 : 500 }
      )
    }

    const sale = data.sale
    const followUpResolved =
      Number(data.followUpsResolved || 0) > 0

    return NextResponse.json(
      {
        message: lead_id
          ? 'Sale created successfully. Lead status updated to Converted.'
          : 'Sale created successfully.',
        sale,
        followUpResolved,
      },
      { status: 201 }
    )
  } catch (error) {
    console.error('Sales creation API error:', error)

    return NextResponse.json(
      { error: 'An unexpected error occurred.' },
      { status: 500 }
    )
  }
}