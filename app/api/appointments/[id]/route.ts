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

    const token = authorization.slice(7)
    const supabase = getSupabaseClient(token)

    const { data: authData, error: authError } =
      await supabase.auth.getUser(token)

    if (authError || !authData.user) {
      return NextResponse.json(
        { error: 'Authentication failed.' },
        { status: 401 }
      )
    }

    const { id } = await context.params
    const body = await request.json()
    const allowedStatuses = [
      'Scheduled',
      'Confirmed',
      'Completed',
      'Cancelled',
    ]

    if (
      typeof body.status !== 'string' ||
      !allowedStatuses.includes(body.status)
    ) {
      return NextResponse.json(
        { error: 'Invalid appointment status.' },
        { status: 400 }
      )
    }

    const { data: appointment, error } = await supabase
      .from('appointments')
      .update({ status: body.status })
      .eq('id', id)
      .eq('user_id', authData.user.id)
      .select('*')
      .single()

    if (error) {
      throw error
    }

    return NextResponse.json({
      message: 'Appointment status updated successfully.',
      appointment,
    })
  } catch (error) {
    console.error('APPOINTMENTS PATCH ERROR:', error)

    return NextResponse.json(
      {
        error: error instanceof Error
          ? error.message
          : 'Unable to update appointment status.',
      },
      { status: 500 }
    )
  }
}