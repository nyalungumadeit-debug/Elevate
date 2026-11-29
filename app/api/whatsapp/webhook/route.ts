import { createHmac, timingSafeEqual } from 'crypto'
import OpenAI from 'openai'

export async function GET(request: Request) {
  const url = new URL(request.url)

  const mode = url.searchParams.get('hub.mode')
  const token = url.searchParams.get('hub.verify_token')
  const challenge = url.searchParams.get('hub.challenge')

  if (
    mode === 'subscribe' &&
    token === process.env.WHATSAPP_VERIFY_TOKEN &&
    challenge
  ) {
    return new Response(challenge, { status: 200 })
  }

  return new Response('Verification failed', { status: 403 })
}

export async function POST(request: Request) {
  try {
    const body = await request.text()
    const signature = request.headers.get('x-hub-signature-256')
    const appSecret = process.env.META_APP_SECRET

    if (!signature || !appSecret) {
      return new Response('Unauthorized', { status: 401 })
    }

    const expected =
      'sha256=' +
      createHmac('sha256', appSecret).update(body).digest('hex')

    const receivedBuffer = Buffer.from(signature)
    const expectedBuffer = Buffer.from(expected)

    if (
      receivedBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(receivedBuffer, expectedBuffer)
    ) {
      return new Response('Invalid signature', { status: 401 })
    }

    const data = JSON.parse(body)

    const apiKey = process.env.OPENAI_API_KEY?.trim()
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim()
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()

    if (!apiKey || !accessToken || !phoneNumberId) {
      console.error('WhatsApp AI configuration is incomplete.')
      return Response.json({ success: true })
    }

    const openai = new OpenAI({
      apiKey,
      timeout: 60000,
      maxRetries: 1,
    })

    for (const entry of data.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const message of change.value?.messages ?? []) {
          const customerNumber = message.from
          const customerMessage = message.text?.body

          console.log('INCOMING WHATSAPP MESSAGE:', {
            from: customerNumber,
            type: message.type,
            id: message.id,
          })

          // Only process incoming text messages.
          if (
            message.type !== 'text' ||
            !customerNumber ||
            !customerMessage?.trim()
          ) {
            continue
          }

          try {
            // 1. Generate the AI response.
            const completion = await openai.responses.create({
              model: 'gpt-6-luna',
              instructions:
                'You are NexaFlow AI, a professional customer service assistant. Write friendly, helpful and professional replies to customer WhatsApp messages. Keep replies concise and conversational. Never invent prices, promises, availability or business policies. If information is missing, ask one relevant follow-up question.',
              input: customerMessage.trim(),
              max_output_tokens: 300,
            })

            const aiResponse = completion.output_text?.trim()

            if (!aiResponse) {
              throw new Error('OpenAI returned an empty response.')
            }

            console.log('WHATSAPP AI RESPONSE GENERATED.')

            // 2. Send the AI response to the customer.
            const whatsappResult = await fetch(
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
                  to: customerNumber,
                  type: 'text',
                  text: {
                    body: aiResponse,
                  },
                }),
              }
            )

            const responseText = await whatsappResult.text()

            let whatsappData: any

            try {
              whatsappData = JSON.parse(responseText)
            } catch {
              throw new Error(
                `Unexpected WhatsApp response: HTTP ${whatsappResult.status}`
              )
            }

            if (!whatsappResult.ok) {
              throw new Error(
                whatsappData.error?.message ||
                `WhatsApp sending failed: HTTP ${whatsappResult.status}`
              )
            }

            console.log(
              'WHATSAPP AI REPLY SENT:',
              whatsappData.messages?.[0]?.id
            )
          } catch (error) {
            console.error(
              'WHATSAPP AI REPLY ERROR:',
              error instanceof Error ? error.message : error
            )
          }
        }
      }
    }

    return Response.json({ success: true })
  } catch (error) {
    console.error('WHATSAPP WEBHOOK ERROR:', error)

    return new Response('Webhook error', { status: 500 })
  }
}