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

export async function GET(request: Request) {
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

    const { data: appointments, error } = await supabase
      .from('appointments')
      .select('*')
      .eq('user_id', authData.user.id)
      .order('appointment_date', { ascending: true })
      .order('appointment_time', { ascending: true })

    if (error) {
      throw error
    }

    return NextResponse.json({
      appointments: appointments ?? [],
      totalAppointments: appointments?.length ?? 0,
    })
  } catch (error) {
    console.error('APPOINTMENTS GET ERROR:', error)

    return NextResponse.json(
      {
        error: error instanceof Error
          ? error.message
          : 'Unable to load appointments.',
      },
      { status: 500 }
    )
  }
}

export async function POST(request: Request) {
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

    const body = await request.json()

    const {
      customer_name,
      customer_email,
      customer_phone,
      appointment_date,
      appointment_time,
      service,
      notes,
    } = body

    if (
      !customer_name?.trim() ||
      !customer_phone?.trim() ||
      !appointment_date ||
      !appointment_time ||
      !service?.trim()
    ) {
      return NextResponse.json(
        { error: 'Please provide all required appointment details.' },
        { status: 400 }
      )
    }

    const { data: appointment, error } = await supabase
      .from('appointments')
      .insert({
        user_id: authData.user.id,
        customer_name: customer_name.trim(),
        customer_email: customer_email?.trim() || null,
        customer_phone: customer_phone.trim(),
        appointment_date,
        appointment_time,
        service: service.trim(),
        notes: notes?.trim() || null,
      })
      .select('*')
      .single()

    if (error) {
      throw error
    }

    return NextResponse.json(
      {
        message: 'Appointment created successfully.',
        appointment,
      },
      { status: 201 }
    )
  } catch (error) {
    console.error('APPOINTMENTS POST ERROR:', error)

    return NextResponse.json(
      {
        error: error instanceof Error
          ? error.message
          : 'Unable to create appointment.',
      },
      { status: 500 }
    )
  }
}