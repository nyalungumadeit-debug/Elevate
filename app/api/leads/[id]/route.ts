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
    const { status } = body

    const allowedStatuses = [
      'New',
      'Qualified',
      'Contacted',
      'Converted',
      'Lost',
    ]

    if (!allowedStatuses.includes(status)) {
      return NextResponse.json(
        { error: 'Invalid lead status.' },
        { status: 400 }
      )
    }

    // 1. Update the lead status
    const { data: lead, error } = await supabase
      .from('leads')
      .update({ status })
      .eq('id', id)
      .eq('user_id', authData.user.id)
      .select(
        'id, name, email, phone, enquiry, status, ai_response, created_at'
      )
      .single()

    if (error) {
      console.error('LEAD STATUS UPDATE ERROR:', error.message)

      return NextResponse.json(
        { error: error.message },
        { status: 500 }
      )
    }

    // 2. Resolve the follow-up when a lead is Converted or Lost
    let followUpResolved = false
    let followUpError: string | null = null

    if (status === 'Converted' || status === 'Lost') {
      const resolvedAt = new Date().toISOString()

      const { data: followUp, error: followUpUpdateError } =
        await supabase
          .from('lead_follow_ups')
          .update({
            status: 'Resolved',
            resolved_at: resolvedAt,
            updated_at: resolvedAt,
          })
          .eq('lead_id', id)
          .eq('user_id', authData.user.id)
          .neq('status', 'Resolved')
          .select('id')
          .maybeSingle()

      if (followUpUpdateError) {
        followUpError = followUpUpdateError.message
        console.error(
          'FOLLOW-UP RESOLUTION ERROR:',
          followUpError
        )
      } else {
        followUpResolved = Boolean(followUp)
      }
    }

    // 3. Return the updated lead and follow-up result
    return NextResponse.json({
      message: 'Lead status updated successfully.',
      lead,
      followUpResolved,
      followUpError,
    })
  } catch (error) {
    console.error('LEAD STATUS API ERROR:', error)

    return NextResponse.json(
      {
        error: error instanceof Error
          ? error.message
          : 'Unable to update lead status.',
      },
      { status: 500 }
    )
  }
}