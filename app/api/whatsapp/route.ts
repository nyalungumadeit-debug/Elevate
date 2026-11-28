import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

export async function POST(request: Request) {
  try {
    // Require a signed-in Elevate user
    const authorization = request.headers.get('authorization')

    if (!authorization?.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Please sign in.' },
        { status: 401 }
      )
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    )

    const token = authorization.slice(7)
    const { data, error } = await supabase.auth.getUser(token)

    if (error || !data.user) {
      return NextResponse.json(
        { error: 'Authentication failed.' },
        { status: 401 }
      )
    }

    const body = await request.json()
    const { phone, message } = body

    if (
      typeof phone !== 'string' ||
      typeof message !== 'string' ||
      !phone.trim() ||
      !message.trim()
    ) {
      return NextResponse.json(
        { error: 'Phone number and message are required.' },
        { status: 400 }
      )
    }

    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim()
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()

    if (!accessToken || !phoneNumberId) {
      return NextResponse.json(
        { error: 'WhatsApp configuration is missing.' },
        { status: 500 }
      )
    }

    const recipient = phone.replace(/\D/g, '')

    const response = await fetch(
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
          to: recipient,
          type: 'text',
          text: {
            body: message.trim(),
          },
        }),
      }
    )

    const result = await response.json()

    if (!response.ok) {
      console.error('WHATSAPP API ERROR:', result)

      return NextResponse.json(
        { error: result.error?.message || 'WhatsApp message failed.' },
        { status: response.status }
      )
    }

    return NextResponse.json({
      success: true,
      messageId: result.messages?.[0]?.id,
    })
  } catch (error) {
    console.error('WHATSAPP SEND ERROR:', error)

    return NextResponse.json(
      { error: 'Unable to send WhatsApp message.' },
      { status: 500 }
    )
  }
}