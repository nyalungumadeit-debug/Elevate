import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

function getSupabaseClient(token: string) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Supabase configuration is missing.')
  }

  return createClient(supabaseUrl, supabaseAnonKey, {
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

  if (error) {
    console.error('Business membership lookup error:', error)
    return { businessId: null, error: 'Unable to verify business access.', status: 500 }
  }

  if (!memberships || memberships.length === 0) {
    return { businessId: null, error: 'You do not belong to a business.', status: 403 }
  }

  if (requestedBusinessId) {
    if (!isValidUuid(requestedBusinessId)) {
      return { businessId: null, error: 'Invalid business ID.', status: 400 }
    }

    const hasAccess = memberships.some(
      membership => membership.business_id === requestedBusinessId
    )

    if (!hasAccess) {
      return { businessId: null, error: 'You do not have access to this business.', status: 403 }
    }

    return { businessId: requestedBusinessId, error: null, status: 200 }
  }

  if (memberships.length !== 1) {
    return {
      businessId: null,
      error: 'Select a business before recording a payment.',
      status: 400,
    }
  }

  return {
    businessId: memberships[0].business_id,
    error: null,
    status: 200,
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authorization = request.headers.get('authorization')

    if (!authorization?.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401 }
      )
    }

    const token = authorization.slice(7).trim()

    if (!token) {
      return NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401 }
      )
    }

    const supabase = getSupabaseClient(token)

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser(token)

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Authentication failed.' },
        { status: 401 }
      )
    }

    const { businessId, error: businessError, status: businessStatus } =
      await getSelectedBusiness(request, supabase, user.id)

    if (businessError || !businessId) {
      return NextResponse.json(
        { error: businessError || 'Business selection required.' },
        { status: businessStatus }
      )
    }

    const { id } = await context.params

    if (!isValidUuid(id)) {
      return NextResponse.json(
        { error: 'Invalid sale ID.' },
        { status: 400 }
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
    const rawPaymentAmount = input.payment_amount

    if (
      (typeof rawPaymentAmount !== 'number' &&
        typeof rawPaymentAmount !== 'string') ||
      (typeof rawPaymentAmount === 'string' &&
        !/^\d+(\.\d{1,2})?$/.test(rawPaymentAmount.trim()))
    ) {
      return NextResponse.json(
        { error: 'Enter a valid payment amount with no more than two decimal places.' },
        { status: 400 }
      )
    }

    const paymentAmount = Number(rawPaymentAmount)

    if (
      !Number.isFinite(paymentAmount) ||
      paymentAmount <= 0 ||
      Math.abs(paymentAmount * 100 - Math.round(paymentAmount * 100)) > 0.000001
    ) {
      return NextResponse.json(
        { error: 'Enter a valid payment amount with no more than two decimal places.' },
        { status: 400 }
      )
    }

    const paymentMethod = input.payment_method

    if (
      paymentMethod !== undefined &&
      paymentMethod !== null &&
      typeof paymentMethod !== 'string'
    ) {
      return NextResponse.json(
        { error: 'Invalid payment method.' },
        { status: 400 }
      )
    }

    const normalizedMethod =
      typeof paymentMethod === 'string'
        ? paymentMethod.trim()
        : ''

    if (normalizedMethod.length > 60) {
      return NextResponse.json(
        { error: 'Payment method is too long.' },
        { status: 400 }
      )
    }

    const { data: sale, error: saleError } = await supabase
      .from('sales')
      .select('id, total_amount, amount_paid')
      .eq('id', id)
      .eq('business_id', businessId)
      .single()

    if (saleError || !sale) {
      return NextResponse.json(
        { error: 'Sale not found in the selected business.' },
        { status: 404 }
      )
    }

    const totalAmount = Number(sale.total_amount)
    const currentPaid = Number(sale.amount_paid)

    if (
      !Number.isFinite(totalAmount) ||
      !Number.isFinite(currentPaid) ||
      totalAmount < 0 ||
      currentPaid < 0 ||
      currentPaid > totalAmount
    ) {
      console.error('Invalid existing sale payment values.')

      return NextResponse.json(
        { error: 'Unable to verify the current sale balance.' },
        { status: 500 }
      )
    }

    const newPaid = Number(
      (currentPaid + paymentAmount).toFixed(2)
    )

    if (newPaid > totalAmount) {
      return NextResponse.json(
        {
          error: `Payment exceeds the outstanding balance of ${(
            totalAmount - currentPaid
          ).toFixed(2)}.`,
        },
        { status: 400 }
      )
    }

    const paymentStatus =
      newPaid >= totalAmount
        ? 'Paid'
        : newPaid > 0
          ? 'Partially Paid'
          : 'Unpaid'

    // Prevent overwriting a payment recorded by another request.
    const { data: updatedSale, error: updateError } = await supabase
      .from('sales')
      .update({
        amount_paid: newPaid,
        payment_status: paymentStatus,
        payment_method: normalizedMethod || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('business_id', businessId)
      .eq('amount_paid', sale.amount_paid)
      .select()
      .maybeSingle()

    if (updateError) {
      console.error('Payment update error:', updateError)

      return NextResponse.json(
        { error: 'Unable to record payment. Please try again.' },
        { status: 500 }
      )
    }

    if (!updatedSale) {
      return NextResponse.json(
        {
          error: 'This sale was updated by another request. Please refresh and try recording the payment again.',
        },
        { status: 409 }
      )
    }

    return NextResponse.json({
      message: 'Payment recorded successfully.',
      sale: updatedSale,
    })
  } catch (error) {
    console.error('Payment recording error:', error)

    return NextResponse.json(
      { error: 'Something went wrong while recording the payment.' },
      { status: 500 }
    )
  }
}