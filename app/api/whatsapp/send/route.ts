import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization')
    const token = authHeader?.replace('Bearer ', '')

    if (!token) {
      return NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401 }
      )
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY!

    const authClient = createClient(supabaseUrl, supabaseAnonKey)

    const { data: authData, error: authError } =
      await authClient.auth.getUser(token)

    if (authError || !authData.user) {
      return NextResponse.json(
        { error: 'Invalid or expired session.' },
        { status: 401 }
      )
    }

    const { conversationId, message } = await request.json()

    if (
      typeof conversationId !== 'string' ||
      typeof message !== 'string' ||
      !message.trim()
    ) {
      return NextResponse.json(
        { error: 'Conversation and message are required.' },
        { status: 400 }
      )
    }

    const admin = createClient(supabaseUrl, supabaseSecretKey)

    const { data: conversation, error: conversationError } =
      await admin
        .from('whatsapp_conversations')
        .select('id, customer_phone')
        .eq('id', conversationId)
        .eq('user_id', authData.user.id)
        .single()

    if (conversationError || !conversation) {
      return NextResponse.json(
        { error: 'Conversation not found.' },
        { status: 404 }
      )
    }

    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim()

    if (!phoneNumberId || !accessToken) {
      return NextResponse.json(
        { error: 'WhatsApp configuration is missing.' },
        { status: 500 }
      )
    }

    // Send the WhatsApp message first.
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
            body: message.trim(),
          },
        }),
      }
    )

    const whatsappResult = await whatsappResponse.json()

    if (!whatsappResponse.ok) {
      console.error('Full Meta WhatsApp error:', whatsappResult)

      return NextResponse.json(
        {
          error: whatsappResult.error?.message,
          code: whatsappResult.error?.code,
          type: whatsappResult.error?.type,
          subcode: whatsappResult.error?.error_subcode,
          details: whatsappResult.error?.error_data,
          fbtrace_id: whatsappResult.error?.fbtrace_id,
        },
        { status: 400 }
      )
    }

    // Automatically hand the conversation over to a human.
    const { error: handoverError } = await admin
      .from('whatsapp_conversations')
      .update({
        handling_mode: 'human',
        updated_at: new Date().toISOString(),
      })
      .eq('id', conversation.id)

    if (handoverError) {
      console.error('AI handover update error:', handoverError)

      return NextResponse.json(
        {
          error:
            'Message sent, but AI handover could not be activated.',
        },
        { status: 500 }
      )
    }

    // Save the successful manual reply.
    const { error: saveError } = await admin
      .from('whatsapp_messages')
      .insert({
        conversation_id: conversation.id,
        direction: 'outgoing',
        message_text: message.trim(),
        whatsapp_message_id: whatsappResult.messages?.[0]?.id ?? null,
      })

    if (saveError) {
      console.error('Manual WhatsApp message save error:', saveError)

      return NextResponse.json(
        {
          error:
            'Message sent and AI paused, but saving the message failed. Refresh the conversation.',
        },
        { status: 500 }
      )
    }

    // Check Meta's sender details after sending.
    // A diagnostic failure must never block a successful send.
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
      senderPhoneNumberId: phoneNumberId,
      senderDetails,
      senderDiagnosticError,
      metaResponse: whatsappResult,
    })
  } catch (error) {
    console.error('WhatsApp send error:', error)

    return NextResponse.json(
      { error: 'Unable to send WhatsApp message.' },
      { status: 500 }
    )
  }
}