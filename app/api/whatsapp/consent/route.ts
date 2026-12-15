import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

type ConsentRequest = {
  conversationId: string
  marketingOptIn: boolean
  consentSource: 'website_form' | 'written' | 'verbal' | 'other'
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value)
}

function isConsentRequest(value: unknown): value is ConsentRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }

  const body = value as Record<string, unknown>
  const allowedKeys = ['conversationId', 'marketingOptIn', 'consentSource']

  return (
    Object.keys(body).length === allowedKeys.length &&
    Object.keys(body).every((key) => allowedKeys.includes(key)) &&
    typeof body.conversationId === 'string' &&
    isValidUuid(body.conversationId) &&
    typeof body.marketingOptIn === 'boolean' &&
    typeof body.consentSource === 'string' &&
    ['website_form', 'written', 'verbal', 'other'].includes(body.consentSource)
  )
}

export async function POST(request: NextRequest) {
  try {
    // Authenticate the user.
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

    // Validate server configuration.
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
    const serviceKey = process.env.SUPABASE_SECRET_KEY?.trim()

    if (!supabaseUrl || !anonKey || !serviceKey) {
      return NextResponse.json(
        { error: 'Server configuration is unavailable.' },
        { status: 500 }
      )
    }

    const authClient = createClient(supabaseUrl, anonKey)

    const { data: authData, error: authError } =
      await authClient.auth.getUser(token)

    if (authError || !authData.user) {
      return NextResponse.json(
        { error: 'Invalid or expired session.' },
        { status: 401 }
      )
    }

    // Read and validate the request body.
    const contentLength = Number(
      request.headers.get('content-length') || 0
    )

    if (contentLength > 12 * 1024) {
      return NextResponse.json(
        { error: 'Request body is too large.' },
        { status: 413 }
      )
    }

    const rawBody = await request.text()

    if (rawBody.length > 12 * 1024) {
      return NextResponse.json(
        { error: 'Request body is too large.' },
        { status: 413 }
      )
    }

    let parsedBody: unknown

    try {
      parsedBody = JSON.parse(rawBody)
    } catch {
      return NextResponse.json(
        { error: 'Invalid request body.' },
        { status: 400 }
      )
    }

    if (!isConsentRequest(parsedBody)) {
      return NextResponse.json(
        { error: 'Invalid consent details.' },
        { status: 400 }
      )
    }

    const {
      conversationId,
      marketingOptIn,
      consentSource,
    } = parsedBody

    // Create the privileged server-side client.
    const admin = createClient(supabaseUrl, serviceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    // Verify business membership.
    const { data: memberships, error: membershipError } = await admin
      .from('business_members')
      .select('business_id')
      .eq('user_id', authData.user.id)

    if (membershipError) {
      console.error('Consent membership lookup failed:', membershipError)

      return NextResponse.json(
        { error: 'Unable to verify business access.' },
        { status: 500 }
      )
    }

    if (!memberships || memberships.length === 0) {
      return NextResponse.json(
        { error: 'You do not belong to a business.' },
        { status: 403 }
      )
    }

    const requestedBusinessId = request.headers
      .get('x-business-id')
      ?.trim()

    let businessId: string

    if (requestedBusinessId) {
      if (
        !isValidUuid(requestedBusinessId) ||
        !memberships.some(
          (membership: { business_id: string }) =>
            membership.business_id === requestedBusinessId
        )
      ) {
        return NextResponse.json(
          { error: 'You do not have access to this business.' },
          { status: 403 }
        )
      }

      businessId = requestedBusinessId
    } else if (memberships.length === 1) {
      businessId = memberships[0].business_id
    } else {
      return NextResponse.json(
        { error: 'Please select a business.' },
        { status: 400 }
      )
    }

    // Verify that the conversation belongs to this business.
    const { data: conversation, error: conversationError } = await admin
      .from('whatsapp_conversations')
      .select('id, customer_phone')
      .eq('id', conversationId)
      .eq('business_id', businessId)
      .maybeSingle()

    if (conversationError) {
      console.error('Consent conversation lookup failed:', conversationError)

      return NextResponse.json(
        { error: 'Unable to verify the conversation.' },
        { status: 500 }
      )
    }

    if (!conversation) {
      return NextResponse.json(
        { error: 'Conversation not found.' },
        { status: 404 }
      )
    }

    // Save the customer's consent decision.
    const now = new Date().toISOString()

    const consentRecord = {
      business_id: businessId,
      customer_phone: conversation.customer_phone,
      marketing_opt_in: marketingOptIn,
      marketing_opt_in_at: marketingOptIn ? now : null,
      marketing_opt_out_at: marketingOptIn ? null : now,
      consent_source: consentSource,
      updated_at: now,
    }

    const { error: saveError } = await admin
      .from('whatsapp_contact_consents')
      .upsert(consentRecord, {
        onConflict: 'business_id,customer_phone',
      })

    if (saveError) {
      console.error('Consent database update failed:', saveError)

      return NextResponse.json(
        { error: 'Unable to save marketing consent.' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      marketingOptIn,
      message: marketingOptIn
        ? 'Marketing consent recorded.'
        : 'Marketing consent withdrawn.',
    })
  } catch (error) {
    console.error('WhatsApp consent route error:', error)

    return NextResponse.json(
      { error: 'Unable to update marketing consent.' },
      { status: 500 }
    )
  }
}