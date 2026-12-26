import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { parsePhoneNumber } from 'libphonenumber-js/max'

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

async function authenticate(request: Request) {
  const authorization = request.headers.get('authorization')

  if (!authorization?.startsWith('Bearer ')) {
    return null
  }

  const token = authorization.slice(7).trim()

  if (!token) return null

  const supabase = getSupabaseClient(token)
  const { data, error } = await supabase.auth.getUser(token)

  if (error || !data.user) return null

  return {
    supabase,
    user: data.user,
  }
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

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false

  const date = new Date(`${value}T00:00:00Z`)

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  )
}

function isValidTime(value: string) {
  return /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value)
}

export async function GET(request: Request) {
  try {
    const auth = await authenticate(request)

    if (!auth) {
      return NextResponse.json(
        { error: 'Authentication failed. Please sign in.' },
        { status: 401 }
      )
    }

    const selectedBusiness = await getSelectedBusiness(
      request,
      auth.supabase,
      auth.user.id
    )

    if (selectedBusiness.error || !selectedBusiness.businessId) {
      return NextResponse.json(
        { error: selectedBusiness.error },
        { status: selectedBusiness.status }
      )
    }

    const { data: appointments, error } = await auth.supabase
      .from('appointments')
      .select('*')
      .eq('business_id', selectedBusiness.businessId)
      .order('appointment_date', { ascending: true })
      .order('appointment_time', { ascending: true })

    if (error) {
      console.error('APPOINTMENTS FETCH ERROR:', error.message)

      return NextResponse.json(
        { error: 'Unable to load appointments.' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      appointments: appointments ?? [],
      totalAppointments: appointments?.length ?? 0,
    })
  } catch (error) {
    console.error('APPOINTMENTS GET ERROR:', error)

    return NextResponse.json(
      { error: 'Unable to load appointments.' },
      { status: 500 }
    )
  }
}

export async function POST(request: Request) {
  try {
    let body: unknown

    try {
      body = await request.json()
    } catch {
      return NextResponse.json(
        { error: 'Invalid request body.' },
        { status: 400 }
      )
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'Invalid appointment information.' },
        { status: 400 }
      )
    }

    const {
      customer_name,
      customer_email,
      customer_phone,
      appointment_date,
      appointment_time,
      service,
      notes,
    } = body as Record<string, unknown>

    if (
      typeof customer_name !== 'string' ||
      typeof customer_phone !== 'string' ||
      typeof appointment_date !== 'string' ||
      typeof appointment_time !== 'string' ||
      typeof service !== 'string' ||
      (customer_email !== undefined &&
        customer_email !== null &&
        typeof customer_email !== 'string') ||
      (notes !== undefined &&
        notes !== null &&
        typeof notes !== 'string')
    ) {
      return NextResponse.json(
        { error: 'Invalid appointment field types.' },
        { status: 400 }
      )
    }

    const name = customer_name.trim()
    const phone = customer_phone.trim()
    let parsedPhone

    try {
      parsedPhone = parsePhoneNumber(phone)
    } catch {
      parsedPhone = undefined
    }

    if (
      !parsedPhone ||
      !parsedPhone.isPossible() ||
      !parsedPhone.isValid()
    ) {
      return NextResponse.json(
        { error: 'Enter a valid international phone number.' },
        { status: 400 }
      )
    }

    const canonicalPhone = parsedPhone.number
    const email = typeof customer_email === 'string'
      ? customer_email.trim().toLowerCase()
      : ''
    const date = appointment_date.trim()
    const time = appointment_time.trim()
    const cleanService = service.trim()
    const cleanNotes = typeof notes === 'string' ? notes.trim() : ''

    if (!name || !phone || !date || !time || !cleanService) {
      return NextResponse.json(
        { error: 'Please provide all required appointment details.' },
        { status: 400 }
      )
    }

    if (
      name.length > 120 ||
      phone.length > 40 ||
      email.length > 254 ||
      cleanService.length > 200 ||
      cleanNotes.length > 2000
    ) {
      return NextResponse.json(
        { error: 'One or more appointment fields exceed the allowed length.' },
        { status: 400 }
      )
    }

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { error: 'Please provide a valid customer email address.' },
        { status: 400 }
      )
    }

    if (!isValidDate(date) || !isValidTime(time)) {
      return NextResponse.json(
        { error: 'Please provide a valid appointment date and time.' },
        { status: 400 }
      )
    }

    const auth = await authenticate(request)

    if (!auth) {
      return NextResponse.json(
        { error: 'Authentication failed. Please sign in.' },
        { status: 401 }
      )
    }

    const selectedBusiness = await getSelectedBusiness(
      request,
      auth.supabase,
      auth.user.id
    )

    if (selectedBusiness.error || !selectedBusiness.businessId) {
      return NextResponse.json(
        { error: selectedBusiness.error },
        { status: selectedBusiness.status }
      )
    }

    const { data: appointment, error } = await auth.supabase
      .from('appointments')
      .insert({
        user_id: auth.user.id,
        business_id: selectedBusiness.businessId,
        customer_name: name,
        customer_email: email || null,
        customer_phone: canonicalPhone,
        appointment_date: date,
        appointment_time: time,
        service: cleanService,
        notes: cleanNotes || null,
      })
      .select('*')
      .single()

    if (error) {
      console.error('APPOINTMENT INSERT ERROR:', error.message)

      return NextResponse.json(
        { error: 'Unable to create appointment. Please try again.' },
        { status: 500 }
      )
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
      { error: 'Unable to create appointment. Please try again.' },
      { status: 500 }
    )
  }
}