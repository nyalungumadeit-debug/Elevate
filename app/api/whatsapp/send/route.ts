import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

function isValidUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization')

    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401 }
      )
    }

    const token = authHeader.slice(7).trim()

    if (!token) {
      return NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401 }
      )
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
    const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY?.trim()

    if (!supabaseUrl || !supabaseAnonKey || !supabaseSecretKey) {
      console.error('Supabase server configuration is missing.')

      return NextResponse.json(
        { error: 'Server configuration is unavailable.' },
        { status: 500 }
      )
    }

    const authClient = createClient(supabaseUrl, supabaseAnonKey)

    const { data: authData, error: authError } =
      await authClient.auth.getUser(token)

    if (authError || !authData.user) {
      return NextResponse.json(
        { error: 'Invalid or expired session.' },
        { status: 401 }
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
    const conversationId = input.conversationId
    const message = input.message

    if (
      typeof conversationId !== 'string' ||
      !isValidUuid(conversationId) ||
      typeof message !== 'string' ||
      !message.trim() ||
      message.trim().length > 4096
    ) {
      return NextResponse.json(
        {
          error: 'Please provide a valid conversation and message. Messages cannot exceed 4096 characters.',
        },
        { status: 400 }
      )
    }

    const cleanMessage = message.trim()

    const admin = createClient(supabaseUrl, supabaseSecretKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    // Verify the user's membership in the selected business.
    const requestedBusinessId = request.headers
      .get('x-business-id')
      ?.trim()

    const { data: memberships, error: membershipError } = await admin
      .from('business_members')
      .select('business_id')
      .eq('user_id', authData.user.id)

    if (membershipError) {
      console.error('Business membership lookup error:', membershipError)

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

    let businessId: string

    if (requestedBusinessId) {
      if (!isValidUuid(requestedBusinessId)) {
        return NextResponse.json(
          { error: 'Invalid business selection.' },
          { status: 400 }
        )
      }

      const isMember = memberships.some(
        (membership) => membership.business_id === requestedBusinessId
      )

      if (!isMember) {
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
        { error: 'Please select a business before sending a message.' },
        { status: 400 }
      )
    }

    // Find the conversation only within the selected business.
    const { data: conversation, error: conversationError } =
      await admin
        .from('whatsapp_conversations')
        .select('id, customer_phone, business_id')
        .eq('id', conversationId)
        .eq('business_id', businessId)
        .maybeSingle()

    if (conversationError) {
      console.error('Conversation lookup error:', conversationError)

      return NextResponse.json(
        { error: 'Unable to verify the conversation.' },
        { status: 500 }
      )
    }

    if (!conversation) {
      return NextResponse.json(
        { error: 'Conversation not found in the selected business.' },
        { status: 404 }
      )
    }

    // WhatsApp credentials are currently shared environment settings.
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim()

    if (!phoneNumberId || !accessToken) {
      return NextResponse.json(
        { error: 'WhatsApp configuration is missing.' },
        { status: 500 }
      )
    }

    // Send the WhatsApp message through Meta.
    const whatsappResponse = await fetch(
      `https://graph.facebook.com/v26.0/${phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: conversation.customer_phone,
          type: 'text',
          text: {
            body: cleanMessage,
          },
        }),
      }
    )

    const whatsappResult = await whatsappResponse.json()

    if (!whatsappResponse.ok) {
      console.error('Meta WhatsApp send error:', whatsappResult)

      return NextResponse.json(
        { error: 'WhatsApp could not send the message. Please try again.' },
        { status: 400 }
      )
    }

    // Hand the conversation over to a human within this business.
    const { data: updatedConversation, error: handoverError } =
      await admin
        .from('whatsapp_conversations')
        .update({
          handling_mode: 'human',
          updated_at: new Date().toISOString(),
        })
        .eq('id', conversation.id)
        .eq('business_id', businessId)
        .select('id')
        .maybeSingle()

    if (handoverError || !updatedConversation) {
      console.error('AI handover update error:', handoverError)

      return NextResponse.json(
        {
          error: 'Message sent, but AI handover could not be activated. Please check the conversation.',
        },
        { status: 500 }
      )
    }

    // Save the successfully sent manual reply to the same business.
    const { error: saveError } = await admin
      .from('whatsapp_messages')
      .insert({
        conversation_id: conversation.id,
        business_id: businessId,
        direction: 'outgoing',
        message_text: cleanMessage,
        whatsapp_message_id: whatsappResult.messages?.[0]?.id ?? null,
      })

    if (saveError) {
      console.error('Manual WhatsApp message save error:', saveError)

      return NextResponse.json(
        {
          error: 'Message sent and AI paused, but saving the message failed. Refresh the conversation.',
        },
        { status: 500 }
      )
    }

    // Sender diagnostics must never block a successful message.
    let senderDetails = null
    let senderDiagnosticError = null

    try {
      const senderDetailsResponse = await fetch(
        `https://graph.facebook.com/v26.0/${phoneNumberId}?fields=display_phone_number,verified_name`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      )

      const senderDetailsResult = await senderDetailsResponse.json()

      if (senderDetailsResponse.ok) {
        senderDetails = senderDetailsResult
      } else {
        senderDiagnosticError =
          senderDetailsResult.error?.message ?? 'Sender lookup failed.'

        console.error('Meta sender details error:', senderDetailsResult)
      }
    } catch (diagnosticError) {
      senderDiagnosticError =
        diagnosticError instanceof Error
          ? diagnosticError.message
          : 'Sender lookup failed.'

      console.error('Sender diagnostic failed:', diagnosticError)
    }

    return NextResponse.json({
      success: true,
      businessId,
      senderPhoneNumberId: phoneNumberId,
      senderDetails,
      senderDiagnosticError,
      metaMessageId: whatsappResult.messages?.[0]?.id ?? null,
    })
  } catch (error) {
    console.error('WhatsApp send error:', error)

    return NextResponse.json(
      { error: 'Unable to send WhatsApp message.' },
      { status: 500 }
    )
  }
}