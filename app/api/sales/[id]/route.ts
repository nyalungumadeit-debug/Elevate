import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

function getSupabaseClient(token: string) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Supabase environment variables are missing.')
  }

  return createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  })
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

    const token = authorization.slice(7)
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

    const { id } = await context.params
    const body = await request.json()

    const paymentAmount = Number(body.payment_amount)

    if (
      !Number.isFinite(paymentAmount) ||
      paymentAmount <= 0
    ) {
      return NextResponse.json(
        { error: 'Enter a valid payment amount greater than zero.' },
        { status: 400 }
      )
    }

    const { data: sale, error: saleError } = await supabase
      .from('sales')
      .select('id, total_amount, amount_paid')
      .eq('id', id)
      .eq('user_id', user.id)
      .single()

    if (saleError || !sale) {
      return NextResponse.json(
        { error: 'Sale not found.' },
        { status: 404 }
      )
    }

    const totalAmount = Number(sale.total_amount)
    const currentPaid = Number(sale.amount_paid)
    const newPaid = currentPaid + paymentAmount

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

    const { data: updatedSale, error: updateError } = await supabase
      .from('sales')
      .update({
        amount_paid: newPaid,
        payment_status: paymentStatus,
        payment_method: body.payment_method || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('user_id', user.id)
      .select()
      .single()

    if (updateError || !updatedSale) {
      return NextResponse.json(
        { error: updateError?.message || 'Unable to record payment.' },
        { status: 500 }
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