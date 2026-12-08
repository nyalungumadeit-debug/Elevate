import { NextResponse } from 'next/server'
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

async function getSelectedBusiness(
  request: Request,
  supabase: ReturnType<typeof getSupabaseClient>,
  userId: string
) {
  const requestedBusinessId = request.headers.get('x-business-id')

  const { data: memberships, error } = await supabase
    .from('business_members')
    .select('business_id')
    .eq('user_id', userId)

  if (error) {
    console.error('BUSINESS MEMBERSHIP ERROR:', error.message)
    return { businessId: null, error: 'Unable to verify business access.', status: 500 }
  }

  if (!memberships?.length) {
    return { businessId: null, error: 'You do not belong to a business.', status: 403 }
  }

  if (requestedBusinessId) {
    const hasAccess = memberships.some(
      membership => membership.business_id === requestedBusinessId
    )

    if (!hasAccess) {
      return { businessId: null, error: 'You do not have access to the selected business.', status: 403 }
    }

    return { businessId: requestedBusinessId, error: null, status: 200 }
  }

  if (memberships.length !== 1) {
    return {
      businessId: null,
      error: 'Please select a business before continuing.',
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
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authorization = request.headers.get('authorization')

    if (!authorization?.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Please sign in.' },
        { status: 401 }
      )
    }

    const token = authorization.slice(7).trim()

    if (!token) {
      return NextResponse.json(
        { error: 'Please sign in.' },
        { status: 401 }
      )
    }

    const supabase = getSupabaseClient(token)

    const { data: authData, error: authError } =
      await supabase.auth.getUser(token)

    if (authError || !authData.user) {
      return NextResponse.json(
        { error: 'Authentication failed.' },
        { status: 401 }
      )
    }

    const selectedBusiness = await getSelectedBusiness(
      request,
      supabase,
      authData.user.id
    )

    if (selectedBusiness.error || !selectedBusiness.businessId) {
      return NextResponse.json(
        { error: selectedBusiness.error },
        { status: selectedBusiness.status }
      )
    }

    const { id } = await context.params

    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

    if (!uuidPattern.test(id)) {
      return NextResponse.json(
        { error: 'Invalid appointment ID.' },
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

    const status = (body as Record<string, unknown>).status

    const allowedStatuses = [
      'Scheduled',
      'Confirmed',
      'Completed',
      'Cancelled',
    ]

    if (
      typeof status !== 'string' ||
      !allowedStatuses.includes(status)
    ) {
      return NextResponse.json(
        { error: 'Invalid appointment status.' },
        { status: 400 }
      )
    }

    const { data: appointment, error } = await supabase
      .from('appointments')
      .update({ status })
      .eq('id', id)
      .eq('business_id', selectedBusiness.businessId)
      .select('*')
      .maybeSingle()

    if (error) {
      console.error('APPOINTMENT UPDATE DATABASE ERROR:', error)

      return NextResponse.json(
        { error: 'Unable to update appointment. Please try again.' },
        { status: 500 }
      )
    }

    if (!appointment) {
      return NextResponse.json(
        { error: 'Appointment not found in the selected business.' },
        { status: 404 }
      )
    }

    return NextResponse.json({
      message: 'Appointment status updated successfully.',
      appointment,
    })
  } catch (error) {
    console.error('APPOINTMENTS PATCH ERROR:', error)

    return NextResponse.json(
      { error: 'Unable to update appointment status.' },
      { status: 500 }
    )
  }
}