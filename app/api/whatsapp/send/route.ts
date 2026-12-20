import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { reconcilePendingWhatsAppStatus } from '../status-recovery'

type AdminClient = ReturnType<typeof createClient<any>>

function isValidUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

async function updateSendRequest(
  admin: AdminClient,
  requestId: string,
  businessId: string,
  updates: Record<string, unknown>
) {
  return admin
    .from('whatsapp_send_requests')
    .update({
      ...updates,
      updated_at: new Date().toISOString(),
    })
    .eq('id', requestId)
    .eq('business_id', businessId)
}

export async function POST(request: NextRequest) {
  let admin: AdminClient | null = null
  let reservedRequestId: string | null = null
  let reservedBusinessId: string | null = null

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

    const authClient = createClient<any>(supabaseUrl, supabaseAnonKey)

    const { data: authData, error: authError } =
      await authClient.auth.getUser(token)

    if (authError || !authData.user) {
      return NextResponse.json(
        { error: 'Invalid or expired session.' },
        { status: 401 }
      )
    }

    const contentLength = Number(request.headers.get('content-length') || 0)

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

    let body: unknown

    try {
      body = JSON.parse(rawBody)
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
    const allowedKeys = ['conversationId', 'message', 'clientRequestId']
    const suppliedKeys = Object.keys(input)

    if (
      suppliedKeys.length !== allowedKeys.length ||
      suppliedKeys.some((key) => !allowedKeys.includes(key))
    ) {
      return NextResponse.json(
        { error: 'Invalid request fields.' },
        { status: 400 }
      )
    }

    const conversationId = input.conversationId
    const message = input.message
    const clientRequestId = input.clientRequestId

    if (
      typeof conversationId !== 'string' ||
      !isValidUuid(conversationId) ||
      typeof clientRequestId !== 'string' ||
      !isValidUuid(clientRequestId) ||
      typeof message !== 'string' ||
      !message.trim() ||
      message.trim().length > 4096
    ) {
      return NextResponse.json(
        {
          error: 'Please provide a valid conversation, request ID and message. Messages cannot exceed 4096 characters.',
        },
        { status: 400 }
      )
    }

    const cleanMessage = message.trim()

    admin = createClient<any>(supabaseUrl, supabaseSecretKey, {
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
        (membership: { business_id: string }) =>
          membership.business_id === requestedBusinessId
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

    // Verify that the conversation belongs to the selected business.
    const { data: conversation, error: conversationError } = await admin
      .from('whatsapp_conversations')
      .select('id, customer_phone')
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

    // Reserve the request before contacting Meta.
    const { data: reservation, error: reservationError } = await admin
      .from('whatsapp_send_requests')
      .insert({
        business_id: businessId,
        conversation_id: conversation.id,
        user_id: authData.user.id,
        client_request_id: clientRequestId,
        message_text: cleanMessage,
        status: 'pending',
      })
      .select('id')
      .single()

    if (reservationError) {
      if (reservationError.code === '23505') {
        const { data: existingRequest, error: existingError } = await admin
          .from('whatsapp_send_requests')
          .select('status, whatsapp_message_id')
          .eq('business_id', businessId)
          .eq('client_request_id', clientRequestId)
          .maybeSingle()

        if (existingError) {
          console.error('Duplicate send lookup error:', existingError)

          return NextResponse.json(
            { error: 'Unable to verify the previous send attempt.' },
            { status: 500 }
          )
        }

        if (existingRequest?.status === 'sent') {
          return NextResponse.json({
            success: true,
            alreadyProcessed: true,
            businessId,
            metaMessageId: existingRequest.whatsapp_message_id,
          })
        }

        if (existingRequest?.status === 'failed') {
          return NextResponse.json(
            {
              error: 'This send request previously failed. Start a new send attempt if you want to try again.',
            },
            { status: 409 }
          )
        }

        return NextResponse.json(
          {
            error: 'This send request is already processing or has an uncertain outcome. Check the conversation before trying again.',
          },
          { status: 409 }
        )
      }

      console.error('Send request reservation error:', reservationError)

      return NextResponse.json(
        { error: 'Unable to reserve this send request.' },
        { status: 500 }
      )
    }

    reservedRequestId = reservation.id
    reservedBusinessId = businessId

    // Pause AI before sending the manual message.
    const { data: updatedConversation, error: handoverError } = await admin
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

      await updateSendRequest(admin, reservation.id, businessId, {
        status: 'failed',
        error_message: 'AI handover could not be activated.',
      })

      return NextResponse.json(
        { error: 'AI handover could not be activated. The message was not sent.' },
        { status: 500 }
      )
    }

    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim()

    if (!phoneNumberId || !accessToken) {
      await updateSendRequest(admin, reservation.id, businessId, {
        status: 'failed',
        error_message: 'WhatsApp configuration is missing.',
      })

      return NextResponse.json(
        { error: 'WhatsApp configuration is missing.' },
        { status: 500 }
      )
    }

    // Send the message through Meta.
    let whatsappResponse: Response

    try {
      whatsappResponse = await fetch(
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
    } catch (sendError) {
      console.error('WhatsApp send network error:', sendError)

      await updateSendRequest(admin, reservation.id, businessId, {
        status: 'unknown',
        error_message: 'The connection failed before the send outcome could be confirmed.',
      })

      return NextResponse.json(
        {
          error: 'WhatsApp send outcome could not be confirmed. Check the conversation before attempting another send.',
          outcomeUnknown: true,
        },
        { status: 502 }
      )
    }

    let whatsappResult: any = null

    try {
      whatsappResult = await whatsappResponse.json()
    } catch {
      // A successful HTTP response without readable JSON is uncertain.
    }

    if (!whatsappResponse.ok) {
      console.error('Meta WhatsApp send error:', whatsappResult)

      await updateSendRequest(admin, reservation.id, businessId, {
        status: 'failed',
        error_message: 'Meta rejected the WhatsApp send request.',
      })

      return NextResponse.json(
        { error: 'WhatsApp could not send the message. Please start a new send attempt.' },
        { status: 400 }
      )
    }

    const metaMessageId = whatsappResult?.messages?.[0]?.id ?? null

    if (!metaMessageId) {
      await updateSendRequest(admin, reservation.id, businessId, {
        status: 'unknown',
        error_message: 'Meta accepted the request but did not return a message ID.',
      })

      return NextResponse.json(
        {
          error: 'WhatsApp send outcome could not be fully confirmed. Check the conversation before trying again.',
          outcomeUnknown: true,
        },
        { status: 502 }
      )
    }

    // Record Meta acceptance before saving conversation history.
    const { error: sentUpdateError } = await updateSendRequest(
      admin,
      reservation.id,
      businessId,
      {
        status: 'sent',
        whatsapp_message_id: metaMessageId,
        error_message: null,
      }
    )

    if (sentUpdateError) {
      console.error('Send request success update error:', sentUpdateError)

      return NextResponse.json(
        {
          error: 'WhatsApp accepted the message, but its send record could not be updated. Do not resend until you check the conversation.',
          outcomeUnknown: true,
        },
        { status: 500 }
      )
    }

    // Save the successfully sent message in conversation history.
    const { error: saveError } = await admin
      .from('whatsapp_messages')
      .insert({
        conversation_id: conversation.id,
        business_id: businessId,
        direction: 'outgoing',
        message_text: cleanMessage,
        whatsapp_message_id: metaMessageId,
      })

    if (saveError) {
      console.error('Manual WhatsApp message save error:', saveError)
    }
    if (!saveError) {
  try {
    await reconcilePendingWhatsAppStatus(
      admin,
      metaMessageId,
      businessId
    )
  } catch (recoveryError) {
    console.error(
      'Pending WhatsApp status recovery failed:',
      recoveryError
    )
  }
}

    // Sender diagnostics must never block a successful send.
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
      metaMessageId,
      historySaved: !saveError,
    })
  } catch (error) {
    console.error('WhatsApp send error:', error)

    if (admin && reservedRequestId && reservedBusinessId) {
      try {
        await updateSendRequest(admin, reservedRequestId, reservedBusinessId, {
          status: 'unknown',
          error_message: 'The server could not confirm the final send outcome.',
        })
      } catch (updateError) {
        console.error('Unable to update uncertain send request:', updateError)
      }
    }

    return NextResponse.json(
      {
        error: 'Unable to confirm the WhatsApp send outcome. Check the conversation before trying again.',
      },
      { status: 500 }
    )
  }
}