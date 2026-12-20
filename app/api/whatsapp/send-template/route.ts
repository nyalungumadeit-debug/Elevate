import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { reconcilePendingWhatsAppStatus } from '../status-recovery'

type AdminClient = ReturnType<typeof createClient<any>>

const TEMPLATE_NAME = 'customer_follow_up'
const TEMPLATE_LANGUAGE = 'en'

const TEMPLATE_MESSAGE =
  "Hi there, we're following up on your previous enquiry. Would you still like assistance? We're happy to help."

function isValidUuid(value: string): boolean {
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
    // Authenticate the user.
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

    // Check server configuration.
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

    // Read and validate request body.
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
    const allowedKeys = ['conversationId', 'clientRequestId']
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
    const clientRequestId = input.clientRequestId

    if (
      typeof conversationId !== 'string' ||
      !isValidUuid(conversationId) ||
      typeof clientRequestId !== 'string' ||
      !isValidUuid(clientRequestId)
    ) {
      return NextResponse.json(
        { error: 'A valid conversation and request ID are required.' },
        { status: 400 }
      )
    }

    // Create the privileged server-side client.
    admin = createClient(supabaseUrl, serviceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    // Verify business membership.
    const requestedBusinessId = request.headers
      .get('x-business-id')
      ?.trim()

    const { data: memberships, error: membershipError } = await admin
      .from('business_members')
      .select('business_id')
      .eq('user_id', authData.user.id)

    if (membershipError) {
      console.error('Template membership lookup error:', membershipError)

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
        { error: 'Please select a business before sending a template.' },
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
      console.error('Template conversation lookup error:', conversationError)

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

    // Require recorded marketing consent.
    const { data: consent, error: consentError } = await admin
      .from('whatsapp_contact_consents')
      .select('marketing_opt_in, marketing_opt_in_at')
      .eq('business_id', businessId)
      .eq('customer_phone', conversation.customer_phone)
      .eq('marketing_opt_in', true)
      .not('marketing_opt_in_at', 'is', null)
      .maybeSingle()

    if (consentError) {
      console.error('Marketing consent lookup error:', consentError)

      return NextResponse.json(
        { error: 'Unable to verify marketing consent.' },
        { status: 500 }
      )
    }

    if (!consent) {
      return NextResponse.json(
        {
          error: 'This customer has not provided recorded marketing consent. The template was not sent.',
          consentRequired: true,
        },
        { status: 403 }
      )
    }

    // Reserve the request to prevent duplicate sends.
    const { data: reservation, error: reservationError } = await admin
      .from('whatsapp_send_requests')
      .insert({
        business_id: businessId,
        conversation_id: conversation.id,
        user_id: authData.user.id,
        client_request_id: clientRequestId,
        message_text: TEMPLATE_MESSAGE,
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
          return NextResponse.json(
            { error: 'Unable to verify the previous send attempt.' },
            { status: 500 }
          )
        }

        if (existingRequest?.status === 'sent') {
          return NextResponse.json({
            success: true,
            alreadyProcessed: true,
            metaMessageId: existingRequest.whatsapp_message_id,
          })
        }

        if (existingRequest?.status === 'failed') {
          return NextResponse.json(
            { error: 'This send request previously failed. Start a new attempt.' },
            { status: 409 }
          )
        }

        return NextResponse.json(
          { error: 'This send request is already processing or has an uncertain outcome. Check the conversation before retrying.' },
          { status: 409 }
        )
      }

      console.error('Template reservation error:', reservationError)

      return NextResponse.json(
        { error: 'Unable to reserve this template send.' },
        { status: 500 }
      )
    }

    reservedRequestId = reservation.id
    reservedBusinessId = businessId

    // Switch the conversation to human handling.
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
      await updateSendRequest(admin, reservation.id, businessId, {
        status: 'failed',
        error_message: 'AI handover could not be activated.',
      })

      return NextResponse.json(
        { error: 'AI handover could not be activated. The template was not sent.' },
        { status: 500 }
      )
    }

    // Check WhatsApp configuration.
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

    // Send the approved Meta template.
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
            type: 'template',
            template: {
              name: TEMPLATE_NAME,
              language: {
                code: TEMPLATE_LANGUAGE,
              },
              components: [
                {
                  type: 'body',
                  parameters: [
                    {
                      type: 'text',
                      text: 'there',
                    },
                  ],
                },
              ],
            },
          }),
        }
      )
    } catch (sendError) {
      console.error('Template send network error:', sendError)

      await updateSendRequest(admin, reservation.id, businessId, {
        status: 'unknown',
        error_message: 'The connection failed before the send outcome could be confirmed.',
      })

      return NextResponse.json(
        {
          error: 'Template send outcome could not be confirmed. Check the conversation before retrying.',
          outcomeUnknown: true,
        },
        { status: 502 }
      )
    }

    let whatsappResult: any = null

    try {
      whatsappResult = await whatsappResponse.json()
    } catch {
      // The response could not be parsed.
    }

    if (!whatsappResponse.ok) {
      console.error('Meta template send error:', whatsappResult)

      await updateSendRequest(admin, reservation.id, businessId, {
        status: 'failed',
        error_message: 'Meta rejected the template send request.',
      })

      return NextResponse.json(
        { error: 'WhatsApp could not send the template. Check the template approval and language settings.' },
        { status: 400 }
      )
    }

    const metaMessageId = whatsappResult?.messages?.[0]?.id

    if (typeof metaMessageId !== 'string' || !metaMessageId) {
      await updateSendRequest(admin, reservation.id, businessId, {
        status: 'unknown',
        error_message: 'Meta accepted the request but did not return a message ID.',
      })

      return NextResponse.json(
        {
          error: 'WhatsApp send outcome could not be fully confirmed. Check the conversation before retrying.',
          outcomeUnknown: true,
        },
        { status: 502 }
      )
    }

    // Record Meta acceptance.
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
      console.error('Template send status update error:', sentUpdateError)

      return NextResponse.json(
        {
          error: 'Meta accepted the template, but the send record could not be updated. Do not resend until you check the conversation.',
          outcomeUnknown: true,
        },
        { status: 500 }
      )
    }

    // Save the outgoing message for conversation history and delivery tracking.
    const { error: saveError } = await admin
      .from('whatsapp_messages')
      .insert({
        conversation_id: conversation.id,
        business_id: businessId,
        direction: 'outgoing',
        message_text: TEMPLATE_MESSAGE,
        whatsapp_message_id: metaMessageId,
        delivery_status: 'sent',
        delivery_status_at: new Date().toISOString(),
      })

    if (saveError) {
      console.error('Template message history save error:', saveError)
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

    return NextResponse.json({
      success: true,
      metaMessageId,
      historySaved: !saveError,
      message: 'Meta accepted the template message.',
    })
  } catch (error) {
    console.error('WhatsApp template send error:', error)

    if (admin && reservedRequestId && reservedBusinessId) {
      try {
        await updateSendRequest(admin, reservedRequestId, reservedBusinessId, {
          status: 'unknown',
          error_message: 'The server could not confirm the final template send outcome.',
        })
      } catch (updateError) {
        console.error('Template request status update error:', updateError)
      }
    }

    return NextResponse.json(
      {
        error: 'Unable to confirm the template send outcome. Check the conversation before retrying.',
      },
      { status: 500 }
    )
  }
}