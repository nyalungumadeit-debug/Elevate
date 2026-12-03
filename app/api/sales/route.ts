import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

function getSupabaseClient(token: string) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Supabase environment variables are missing.')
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

  const token = authorization.slice(7)
  const supabase = getSupabaseClient(token)

  const { data: { user }, error } = await supabase.auth.getUser(token)

  if (error || !user) {
    return { error: 'Authentication failed.', status: 401 as const }
  }

  return { supabase, user }
}

// GET: Retrieve sales and calculate revenue figures
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticate(request)

    if ('error' in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      )
    }

    const { data: sales, error } = await auth.supabase
      .from('sales')
      .select('*')
      .eq('user_id', auth.user.id)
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
        sum + Math.max(
          0,
          Number(sale.total_amount || 0) - Number(sale.amount_paid || 0)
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

// POST: Create a new sale and automatically convert its linked lead
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticate(request)

    if ('error' in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      )
    }

    const body = await request.json()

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
    } = body

    const total = Number(total_amount)
    const paid = Number(amount_paid)

    if (
      !customer_name ||
      !description ||
      !Number.isFinite(total) ||
      !Number.isFinite(paid) ||
      total < 0 ||
      paid < 0 ||
      paid > total
    ) {
      return NextResponse.json(
        { error: 'Please provide valid sale details and payment amounts.' },
        { status: 400 }
      )
    }

    // Verify that the selected lead belongs to this user.
    if (lead_id) {
      const { data: lead, error: leadError } = await auth.supabase
        .from('leads')
        .select('id')
        .eq('id', lead_id)
        .eq('user_id', auth.user.id)
        .maybeSingle()

      if (leadError || !lead) {
        return NextResponse.json(
          { error: 'The selected lead was not found.' },
          { status: 400 }
        )
      }
    }

    const payment_status =
      paid >= total ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Unpaid'

    // Create the sale.
    const { data: sale, error } = await auth.supabase
      .from('sales')
      .insert({
        user_id: auth.user.id,
        appointment_id: appointment_id || null,
        lead_id: lead_id || null,
        customer_name,
        customer_email: customer_email || null,
        customer_phone: customer_phone || null,
        description,
        total_amount: total,
        amount_paid: paid,
        payment_status,
        payment_method: payment_method || null,
        sale_date: sale_date || undefined,
        due_date: due_date || null,
        notes: notes || null,
      })
      .select()
      .single()

    if (error || !sale) {
      console.error('Sale creation error:', error)
      return NextResponse.json(
        { error: 'Unable to create sale.' },
        { status: 500 }
      )
    }

    let followUpResolved = false
    let followUpError: string | null = null

    // Automatically update the linked lead to Converted.
    if (lead_id) {
      const { data: updatedLead, error: leadUpdateError } =
        await auth.supabase
          .from('leads')
          .update({ status: 'Converted' })
          .eq('id', lead_id)
          .eq('user_id', auth.user.id)
          .select('id')
          .maybeSingle()

      if (leadUpdateError || !updatedLead) {
        console.error('Lead conversion update error:', leadUpdateError)

        return NextResponse.json(
          {
            error:
              'The sale was created successfully, but the lead status could not be updated. Do not submit the sale again.',
            sale,
          },
          { status: 500 }
        )
      }

      // Automatically resolve the linked follow-up.
      const { data: resolvedFollowUp, error: followUpUpdateError } =
        await auth.supabase
          .from('lead_follow_ups')
          .update({
            status: 'Resolved',
            resolved_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('lead_id', lead_id)
          .eq('user_id', auth.user.id)
          .in('status', ['Pending', 'Contacted'])
          .select('id')
          .maybeSingle()

      if (followUpUpdateError) {
        console.error(
          'Follow-up resolution error:',
          followUpUpdateError
        )

        followUpError = followUpUpdateError.message
      } else {
        followUpResolved = Boolean(resolvedFollowUp)
      }
    }

    return NextResponse.json(
      {
        message: lead_id
          ? 'Sale created successfully. Lead status updated to Converted.'
          : 'Sale created successfully.',
        sale,
        followUpResolved,
        ...(followUpError ? { followUpError } : {}),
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