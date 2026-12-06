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

function isValidUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

async function authenticate(request: Request) {
  const authorization = request.headers.get('authorization')

  if (!authorization?.startsWith('Bearer ')) {
    return {
      error: 'Please sign in.',
      status: 401,
    } as const
  }

  const token = authorization.slice(7).trim()

  if (!token) {
    return {
      error: 'Please sign in.',
      status: 401,
    } as const
  }

  const supabase = getSupabaseClient(token)

  const { data, error } = await supabase.auth.getUser(token)

  if (error || !data.user) {
    return {
      error: 'Authentication failed.',
      status: 401,
    } as const
  }

  return {
    supabase,
    user: data.user,
  } as const
}

// GET: Retrieve all follow-ups belonging to the signed-in user.
export async function GET(request: Request) {
  try {
    const auth = await authenticate(request)

    if ('error' in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      )
    }

    const { data, error } = await auth.supabase
      .from('lead_follow_ups')
      .select(`
        id,
        user_id,
        lead_id,
        status,
        due_at,
        reminder_sent_at,
        contacted_at,
        resolved_at,
        created_at,
        updated_at,
        lead:leads (
          id,
          name,
          email,
          phone,
          enquiry,
          status,
          created_at
        )
      `)
      .eq('user_id', auth.user.id)
      .order('due_at', { ascending: true })

    if (error) {
      console.error('FOLLOW-UPS FETCH ERROR:', error)

      return NextResponse.json(
        { error: 'Unable to retrieve follow-ups.' },
        { status: 500 }
      )
    }

    const followUps = data ?? []

    return NextResponse.json({
      followUps,
      totalFollowUps: followUps.length,
      pendingCount: followUps.filter(
        item => item.status === 'Pending'
      ).length,
      contactedCount: followUps.filter(
        item => item.status === 'Contacted'
      ).length,
      resolvedCount: followUps.filter(
        item => item.status === 'Resolved'
      ).length,
      overdueCount: followUps.filter(
        item =>
          item.status === 'Pending' &&
          new Date(item.due_at).getTime() < Date.now()
      ).length,
    })
  } catch (error) {
    console.error('FOLLOW-UPS GET ERROR:', error)

    return NextResponse.json(
      { error: 'An unexpected error occurred.' },
      { status: 500 }
    )
  }
}

// PATCH: Update a follow-up's status.
export async function PATCH(request: Request) {
  try {
    const auth = await authenticate(request)

    if ('error' in auth) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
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
    const id = input.id
    const status = input.status

    const allowedStatuses = [
      'Pending',
      'Contacted',
      'Resolved',
    ]

    if (
      typeof id !== 'string' ||
      !isValidUuid(id) ||
      typeof status !== 'string' ||
      !allowedStatuses.includes(status)
    ) {
      return NextResponse.json(
        { error: 'Please provide a valid follow-up ID and status.' },
        { status: 400 }
      )
    }

    const now = new Date().toISOString()

    const updateData: Record<string, string | null> = {
      status,
      updated_at: now,
    }

    if (status === 'Contacted') {
      updateData.contacted_at = now
      updateData.resolved_at = null
    }

    if (status === 'Resolved') {
      updateData.resolved_at = now
    }

    if (status === 'Pending') {
      updateData.contacted_at = null
      updateData.resolved_at = null
    }

    const { data: followUp, error } = await auth.supabase
      .from('lead_follow_ups')
      .update(updateData)
      .eq('id', id)
      .eq('user_id', auth.user.id)
      .select('*')
      .maybeSingle()

    if (error) {
      console.error('FOLLOW-UP UPDATE ERROR:', error)

      return NextResponse.json(
        { error: 'Unable to update follow-up status.' },
        { status: 500 }
      )
    }

    if (!followUp) {
      return NextResponse.json(
        { error: 'Follow-up not found.' },
        { status: 404 }
      )
    }

    return NextResponse.json({
      message: 'Follow-up updated successfully.',
      followUp,
    })
  } catch (error) {
    console.error('FOLLOW-UPS PATCH ERROR:', error)

    return NextResponse.json(
      { error: 'An unexpected error occurred.' },
      { status: 500 }
    )
  }
}