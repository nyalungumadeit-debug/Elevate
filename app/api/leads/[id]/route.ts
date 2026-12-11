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

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const allowedStatuses = [
  'New',
  'Qualified',
  'Contacted',
  'Converted',
  'Lost',
]

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    // 1. Authenticate the user.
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

    // 2. Validate the lead ID.
    const { id } = await context.params

    if (!uuidPattern.test(id)) {
      return NextResponse.json(
        { error: 'Invalid lead ID.' },
        { status: 400 }
      )
    }

    // 3. Validate the request body.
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

    const bodyKeys = Object.keys(body)

    if (
      bodyKeys.length !== 1 ||
      bodyKeys[0] !== 'status'
    ) {
      return NextResponse.json(
        { error: 'Only the lead status can be updated.' },
        { status: 400 }
      )
    }

    const status = (body as Record<string, unknown>).status

    if (
      typeof status !== 'string' ||
      !allowedStatuses.includes(status)
    ) {
      return NextResponse.json(
        { error: 'Invalid lead status.' },
        { status: 400 }
      )
    }

    // 4. Resolve and verify business ownership.
    const requestedBusinessId =
      request.headers.get('x-business-id')?.trim()

    let businessId: string

    if (requestedBusinessId) {
      if (!uuidPattern.test(requestedBusinessId)) {
        return NextResponse.json(
          { error: 'Invalid business ID.' },
          { status: 400 }
        )
      }

      const { data: membership, error: membershipError } =
        await supabase
          .from('business_members')
          .select('business_id')
          .eq('business_id', requestedBusinessId)
          .eq('user_id', authData.user.id)
          .maybeSingle()

      if (membershipError) {
        console.error(
          'BUSINESS MEMBERSHIP ERROR:',
          membershipError.message
        )

        return NextResponse.json(
          { error: 'Unable to verify business access.' },
          { status: 500 }
        )
      }

      if (!membership) {
        return NextResponse.json(
          { error: 'You do not have access to this business.' },
          { status: 403 }
        )
      }

      businessId = membership.business_id
    } else {
      const { data: memberships, error: membershipError } =
        await supabase
          .from('business_members')
          .select('business_id')
          .eq('user_id', authData.user.id)

      if (membershipError) {
        console.error(
          'BUSINESS MEMBERSHIP ERROR:',
          membershipError.message
        )

        return NextResponse.json(
          { error: 'Unable to verify business access.' },
          { status: 500 }
        )
      }

      if (!memberships?.length) {
        return NextResponse.json(
          { error: 'You do not belong to a business.' },
          { status: 403 }
        )
      }

      if (memberships.length !== 1) {
        return NextResponse.json(
          { error: 'Please select a business before continuing.' },
          { status: 400 }
        )
      }

      businessId = memberships[0].business_id
    }

    // 5. Update only the lead belonging to this business.
    const { data: lead, error: updateError } = await supabase
      .from('leads')
      .update({ status })
      .eq('id', id)
      .eq('business_id', businessId)
      .select(
        'id, name, email, phone, enquiry, status, ai_response, created_at, business_id'
      )
      .maybeSingle()

    if (updateError) {
      console.error(
        'LEAD STATUS UPDATE ERROR:',
        updateError.message
      )

      return NextResponse.json(
        { error: 'Unable to update lead status.' },
        { status: 500 }
      )
    }

    if (!lead) {
      return NextResponse.json(
        { error: 'Lead not found in the selected business.' },
        { status: 404 }
      )
    }

    // 6. Resolve all pending follow-ups when appropriate.
    let followUpResolved = false
    let followUpsResolved = 0
    let followUpError: string | null = null

    if (status === 'Converted' || status === 'Lost') {
      const resolvedAt = new Date().toISOString()

      const { data: followUps, error: followUpUpdateError } =
        await supabase
          .from('lead_follow_ups')
          .update({
            status: 'Resolved',
            resolved_at: resolvedAt,
            updated_at: resolvedAt,
          })
          .eq('lead_id', id)
          .eq('business_id', businessId)
          .neq('status', 'Resolved')
          .select('id')

      if (followUpUpdateError) {
        console.error(
          'FOLLOW-UP RESOLUTION ERROR:',
          followUpUpdateError.message
        )

        followUpError = 'Unable to resolve associated follow-ups.'
      } else {
        followUpsResolved = followUps?.length ?? 0
        followUpResolved = followUpsResolved > 0
      }
    }

    // 7. Return the result.
    return NextResponse.json({
      message: 'Lead status updated successfully.',
      lead,
      followUpResolved,
      followUpsResolved,
      followUpError,
    })
  } catch (error) {
    console.error('LEAD STATUS API ERROR:', error)

    return NextResponse.json(
      { error: 'Unable to update lead status.' },
      { status: 500 }
    )
  }
}