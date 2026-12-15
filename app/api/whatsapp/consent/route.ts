import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

type ConsentSource = 'website_form' | 'written' | 'verbal' | 'other'

type ConsentRequest = {
  conversationId: string
  marketingOptIn: boolean
  consentSource: ConsentSource
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const CONSENT_SOURCES = ['website_form', 'written', 'verbal', 'other']

function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value)
}

function isConsentRequest(value: unknown): value is ConsentRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }

  const body = value as Record<string, unknown>
  const keys = ['conversationId', 'marketingOptIn', 'consentSource']

  return (
    Object.keys(body).length === keys.length &&
    Object.keys(body).every(key => keys.includes(key)) &&
    typeof body.conversationId === 'string' &&
    isValidUuid(body.conversationId) &&
    typeof body.marketingOptIn === 'boolean' &&
    typeof body.consentSource === 'string' &&
    CONSENT_SOURCES.includes(body.consentSource)
  )
}

async function getAuthorizedContext(request: NextRequest) {
  const authorization = request.headers.get('authorization')

  if (!authorization?.startsWith('Bearer ')) {
    return {
      error: NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401 }
      ),
    }
  }

  const token = authorization.slice(7).trim()

  if (!token) {
    return {
      error: NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401 }
      ),
    }
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  const serviceKey = process.env.SUPABASE_SECRET_KEY?.trim()

  if (!supabaseUrl || !anonKey || !serviceKey) {
    return {
      error: NextResponse.json(
        { error: 'Server configuration is unavailable.' },
        { status: 500 }
      ),
    }
  }

  const authClient = createClient<any>(supabaseUrl, anonKey)

  const { data: authData, error: authError } =
    await authClient.auth.getUser(token)

  if (authError || !authData.user) {
    return {
      error: NextResponse.json(
        { error: 'Invalid or expired session.' },
        { status: 401 }
      ),
    }
  }

  const admin = createClient<any>(supabaseUrl, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  })

  const { data: memberships, error: membershipError } = await admin
    .from('business_members')
    .select('business_id')
    .eq('user_id', authData.user.id)

  if (membershipError) {
    console.error('Consent membership lookup error:', membershipError)

    return {
      error: NextResponse.json(
        { error: 'Unable to verify business access.' },
        { status: 500 }
      ),
    }
  }

  if (!memberships?.length) {
    return {
      error: NextResponse.json(
        { error: 'You do not belong to a business.' },
        { status: 403 }
      ),
    }
  }

  const requestedBusinessId = request.headers
    .get('x-business-id')
    ?.trim()

  let businessId: string

  if (requestedBusinessId) {
    if (
      !isValidUuid(requestedBusinessId) ||
      !memberships.some(
        (item: { business_id: string }) =>
          item.business_id === requestedBusinessId
      )
    ) {
      return {
        error: NextResponse.json(
          { error: 'You do not have access to this business.' },
          { status: 403 }
        ),
      }
    }

    businessId = requestedBusinessId
  } else if (memberships.length === 1) {
    businessId = memberships[0].business_id
  } else {
    return {
      error: NextResponse.json(
        { error: 'Please select a business.' },
        { status: 400 }
      ),
    }
  }

  return { admin, businessId }
}

async function getConversation(
  admin: ReturnType<typeof createClient<any>>,
  conversationId: string,
  businessId: string
) {
  return admin
    .from('whatsapp_conversations')
    .select('id, customer_phone')
    .eq('id', conversationId)
    .eq('business_id', businessId)
    .maybeSingle()
}

export async function GET(request: NextRequest) {
  try {
    const context = await getAuthorizedContext(request)

    if ('error' in context) {
      return context.error
    }

    const conversationId =
      request.nextUrl.searchParams.get('conversationId')

    if (!conversationId || !isValidUuid(conversationId)) {
      return NextResponse.json(
        { error: 'A valid conversation ID is required.' },
        { status: 400 }
      )
    }

    const { admin, businessId } = context

    const { data: conversation, error: conversationError } =
      await getConversation(admin, conversationId, businessId)

    if (conversationError) {
      console.error('Consent conversation lookup error:', conversationError)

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

    const { data: consent, error: consentError } = await admin
      .from('whatsapp_contact_consents')
      .select(
        'marketing_opt_in, marketing_opt_in_at, marketing_opt_out_at, consent_source, updated_at'
      )
      .eq('business_id', businessId)
      .eq('customer_phone', conversation.customer_phone)
      .maybeSingle()

    if (consentError) {
      console.error('Consent retrieval error:', consentError)

      return NextResponse.json(
        { error: 'Unable to retrieve marketing consent.' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      consent: consent ?? {
        marketing_opt_in: false,
        marketing_opt_in_at: null,
        marketing_opt_out_at: null,
        consent_source: null,
        updated_at: null,
      },
    })
  } catch (error) {
    console.error('Consent retrieval error:', error)

    return NextResponse.json(
      { error: 'Unable to retrieve marketing consent.' },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  try {
    const context = await getAuthorizedContext(request)

    if ('error' in context) {
      return context.error
    }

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

    if (marketingOptIn && consentSource === 'other') {
      return NextResponse.json(
        { error: "Select a specific source for the customer's consent." },
        { status: 400 }
      )
    }

    const { admin, businessId } = context

    const { data: conversation, error: conversationError } =
      await getConversation(admin, conversationId, businessId)

    if (conversationError) {
      console.error('Consent conversation lookup error:', conversationError)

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

    const now = new Date().toISOString()

    const { error: saveError } = await admin
      .from('whatsapp_contact_consents')
      .upsert(
        {
          business_id: businessId,
          customer_phone: conversation.customer_phone,
          marketing_opt_in: marketingOptIn,
          marketing_opt_in_at: marketingOptIn ? now : null,
          marketing_opt_out_at: marketingOptIn ? null : now,
          consent_source: consentSource,
          updated_at: now,
        },
        {
          onConflict: 'business_id,customer_phone',
        }
      )

    if (saveError) {
      console.error('Consent save error:', saveError)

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
    console.error('WhatsApp consent API error:', error)

    return NextResponse.json(
      { error: 'Unable to update marketing consent.' },
      { status: 500 }
    )
  }
}