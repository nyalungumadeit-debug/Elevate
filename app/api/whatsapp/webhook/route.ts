import { createHmac, timingSafeEqual } from 'crypto'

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
    console.log('WHATSAPP WEBHOOK PAYLOAD:', JSON.stringify(data))

    for (const entry of data.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const message of change.value?.messages ?? []) {
          console.log('INCOMING WHATSAPP MESSAGE:', {
            from: message.from,
            type: message.type,
            text: message.text?.body ?? null,
            id: message.id,
          })
        }
      }
    }

    return Response.json({ success: true })
  } catch (error) {
    console.error('WHATSAPP WEBHOOK ERROR:', error)
    return new Response('Webhook error', { status: 500 })
  }
}