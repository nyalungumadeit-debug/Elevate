import { createHmac, timingSafeEqual } from 'crypto'
import OpenAI from 'openai'
import { createClient } from '@supabase/supabase-js'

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
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const supabaseSecret = process.env.SUPABASE_SECRET_KEY?.trim()
    const userId = process.env.NEXAFLOW_TEST_USER_ID?.trim()

    if (
      !apiKey ||
      !accessToken ||
      !phoneNumberId ||
      !supabaseUrl ||
      !supabaseSecret ||
      !userId
    ) {
      console.error('WhatsApp or Supabase configuration is incomplete.')
      return new Response('Server configuration error', { status: 500 })
    }

    const openai = new OpenAI({
      apiKey,
      timeout: 60000,
      maxRetries: 1,
    })
const supabaseClientStart = Date.now()
    const supabase = createClient(supabaseUrl, supabaseSecret, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })
    const supabaseClientDurationMs =
  Date.now() - supabaseClientStart

console.log(
  'SUPABASE CLIENT CREATION TIME:',
  supabaseClientDurationMs,
  'ms'
)
const supabaseClientTimingDiagnostic = supabase
  .from('whatsapp_ai_diagnostics')
  .insert({
    stage: 'supabase_client_creation',
    duration_ms: supabaseClientDurationMs,
  })

    // Resolve the business connected to the configured WhatsApp owner.
    // Until business-level WhatsApp integrations exist, this webhook
    // supports exactly one business for this configured WhatsApp account.
    const membershipLookupStart = Date.now()
    const { data: memberships, error: membershipError } = await supabase
      .from('business_members')
      .select('business_id')
      .eq('user_id', userId)

    if (membershipError) {
      console.error('WhatsApp business lookup failed:', membershipError)
      return new Response('Business lookup failed', { status: 500 })
    }

    if (!memberships || memberships.length !== 1) {
      console.error(
        'WhatsApp webhook requires exactly one configured business. Found:',
        memberships?.length ?? 0
      )
      return new Response('WhatsApp business mapping is ambiguous', {
        status: 500,
      })
    }

    const businessId = memberships[0].business_id
    const membershipLookupDurationMs = Date.now() - membershipLookupStart

const membershipTimingDiagnostic = supabase
  .from('whatsapp_ai_diagnostics')
  .insert({
    business_id: businessId,
    stage: 'business_lookup_succeeded',
    duration_ms: membershipLookupDurationMs,
  })
console.log('WEBHOOK PAYLOAD SUMMARY:', JSON.stringify(
  (data.entry ?? []).flatMap((entry: any) =>
    (entry.changes ?? []).map((change: any) => ({
      field: change.field,
      messageCount: change.value?.messages?.length ?? 0,
      statusCount: change.value?.statuses?.length ?? 0,
    }))
  )
))
    console.log('WHATSAPP WEBHOOK DIAGNOSTIC:', {
      object: data.object,
      entries: data.entry?.length ?? 0,
      businessId,
      changes: data.entry?.flatMap((entry: any) =>
        (entry.changes ?? []).map((change: any) => ({
          field: change.field,
          phoneNumberId: change.value?.metadata?.phone_number_id,
          configuredPhoneNumberId: phoneNumberId,
          messages: change.value?.messages?.length ?? 0,
          statuses: change.value?.statuses?.length ?? 0,
        }))
      ),
    })

    for (const entry of data.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value

        // Only process messages sent to the configured WhatsApp number.
        if (
          value?.messages?.length &&
          value.metadata?.phone_number_id !== phoneNumberId
        ) {
          console.error('Webhook phone number ID did not match.')
          return new Response('Unexpected WhatsApp phone number', {
            status: 403,
          })
        }

        for (const message of value?.messages ?? []) {
          const customerNumber = message.from
          const customerMessage = message.text?.body
          const whatsappMessageId = message.id

          console.log('INCOMING WHATSAPP MESSAGE:', {
            from: customerNumber,
            type: message.type,
            id: whatsappMessageId,
            businessId,
          })

          if (
            message.type !== 'text' ||
            !customerNumber ||
            !customerMessage?.trim()
          ) {
            continue
          }

          try {
            // 1. Find or create the customer's conversation
            // within the resolved business.
            const { data: existingConversation, error: lookupError } =
              await supabase
                .from('whatsapp_conversations')
                .select('id, handling_mode')
                .eq('business_id', businessId)
                .eq('user_id', userId)
                .eq('customer_phone', customerNumber)
                .maybeSingle()

            if (lookupError) {
              throw new Error(
                `Conversation lookup error: ${lookupError.message}`
              )
            }

            let conversation = existingConversation

            if (!conversation) {
              const { data: newConversation, error: createError } =
                await supabase
                  .from('whatsapp_conversations')
                  .insert({
                    user_id: userId,
                    business_id: businessId,
                    customer_phone: customerNumber,
                    updated_at: new Date().toISOString(),
                  })
                  .select('id, handling_mode')
                  .single()

              if (createError || !newConversation) {
                throw new Error(
                  `Conversation creation error: ${createError?.message}`
                )
              }

              conversation = newConversation
            }

            // 2. Save the incoming message with its business ID.
            const { error: incomingError } = await supabase
              .from('whatsapp_messages')
              .insert({
                conversation_id: conversation.id,
                business_id: businessId,
                direction: 'incoming',
                message_text: customerMessage.trim(),
                whatsapp_message_id: whatsappMessageId ?? null,
              })

            // Ignore a message Meta has already delivered.
            if (incomingError?.code === '23505') {
              console.log('DUPLICATE WHATSAPP MESSAGE SKIPPED.')
              continue
            }

            if (incomingError) {
              throw new Error(
                `Incoming message save failed: ${incomingError.message}`
              )
            }

            // Update activity within the same business.
            const { error: activityError } = await supabase
              .from('whatsapp_conversations')
              .update({
                updated_at: new Date().toISOString(),
              })
              .eq('id', conversation.id)
              .eq('business_id', businessId)

            if (activityError) {
              throw new Error(
                `Conversation activity update failed: ${activityError.message}`
              )
            }

            // Pause AI replies when a human is handling the conversation.
            if (conversation.handling_mode === 'human') {
              console.log('AI PAUSED: HUMAN HANDLING THIS CONVERSATION.')
              continue
            }

           // 3. Retrieve this business conversation's last 10 messages.
const historyStartTime = Date.now()

const { data: history, error: historyError } = await supabase
  .from('whatsapp_messages')
  .select('direction, message_text')
  .eq('conversation_id', conversation.id)
  .eq('business_id', businessId)
  .order('created_at', { ascending: false })
  .limit(10)

if (historyError) {
  throw new Error(
    `Conversation history error: ${historyError.message}`
  )
}

const historyDurationMs = Date.now() - historyStartTime

const historyTimingDiagnostic = supabase
  .from('whatsapp_ai_diagnostics')
  .insert({
    business_id: businessId,
    conversation_id: conversation.id,
    stage: 'history_retrieval_succeeded',
    duration_ms: historyDurationMs,
  })
            const transcript = (history ?? [])
              .reverse()
              .map((item) =>
                `${item.direction === 'incoming' ? 'Customer' : 'NexaFlow AI'}: ${item.message_text}`
              )
              .join('\n')
              const transcriptCharacters = transcript.length
              const transcriptSizeDiagnostic = supabase
  .from('whatsapp_ai_diagnostics')
  .insert({
    business_id: businessId,
    conversation_id: conversation.id,
    stage: 'transcript_size',
    duration_ms: transcriptCharacters,
  })

console.log(
  'AI TRANSCRIPT SIZE:',
  transcriptCharacters,
  'characters'
)

            // 4. Generate a reply using conversation history.
            const aiStartTime = Date.now()
            const completion = await openai.responses.create({
              model: 'gpt-6-luna',
              instructions:
                'You are NexaFlow AI, a professional customer service assistant. Use the conversation history to remember what the customer has already said and maintain context. Respond naturally and conversationally. Avoid asking questions the customer has already answered. Keep replies concise. Never invent prices, promises, availability or business policies. If information is missing, ask one relevant follow-up question.',
              input: transcript,
              max_output_tokens: 300,
            })
            const aiDurationMs = Date.now() - aiStartTime
console.log('AI GENERATION TIME:', aiDurationMs, 'ms')
const aiTimingDiagnostic = supabase
  .from('whatsapp_ai_diagnostics')
  .insert({
    business_id: businessId,
    conversation_id: conversation.id,
    stage: 'ai_generation_succeeded',
    duration_ms: aiDurationMs,
  })
console.log(
  'OPENAI RESPONSE DIAGNOSTIC:',
  JSON.stringify(completion)
)
            const aiResponse = completion.output_text?.trim()

            if (!aiResponse) {
  throw new Error(
    `OpenAI returned an empty response. Response: ${JSON.stringify(completion)}`
  )
}

            console.log('WHATSAPP AI RESPONSE GENERATED.')

            // 5. Recheck human handover immediately before sending.
            const { data: latestConversation, error: latestError } =
              await supabase
                .from('whatsapp_conversations')
                .select('handling_mode')
                .eq('id', conversation.id)
                .eq('business_id', businessId)
                .maybeSingle()

            if (latestError) {
              throw new Error(
                `Handover check failed: ${latestError.message}`
              )
            }

            if (
              !latestConversation ||
              latestConversation.handling_mode === 'human'
            ) {
              console.log('AI REPLY CANCELLED: HUMAN HANDOVER DETECTED.')
              continue
            }

            // 6. Send the AI response to the customer.
            const whatsappSendStart = Date.now()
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
            const whatsappSendDurationMs = Date.now() - whatsappSendStart

console.log(
  'WHATSAPP SEND TIME:',
  whatsappSendDurationMs,
  'ms'
)
            const { error: timingError } = await aiTimingDiagnostic
const { error: whatsappTimingError } = await supabase
  .from('whatsapp_ai_diagnostics')
  .insert({
    business_id: businessId,
    conversation_id: conversation.id,
    stage: 'whatsapp_send_succeeded',
    duration_ms: whatsappSendDurationMs,
  })

if (whatsappTimingError) {
  console.error('WHATSAPP TIMING SAVE ERROR:', whatsappTimingError.message)
}
if (timingError) {
  console.error('AI TIMING SAVE ERROR:', timingError.message)
}
const { error: supabaseClientTimingError } =
  await supabaseClientTimingDiagnostic

if (supabaseClientTimingError) {
  console.error(
    'SUPABASE CLIENT TIMING SAVE ERROR:',
    supabaseClientTimingError.message
  )
}
const { error: membershipTimingError } = await membershipTimingDiagnostic

if (membershipTimingError) {
  console.error(
    'BUSINESS LOOKUP TIMING SAVE ERROR:',
    membershipTimingError.message
  )
}
const { error: historyTimingError } = await historyTimingDiagnostic

if (historyTimingError) {
  console.error('HISTORY TIMING SAVE ERROR:', historyTimingError.message)
}
const { error: transcriptSizeError } = await transcriptSizeDiagnostic

if (transcriptSizeError) {
  console.error('TRANSCRIPT SIZE SAVE ERROR:', transcriptSizeError.message)
}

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

            // 7. Save the successful AI reply with its business ID.
            const outgoingMessageId =
              whatsappData.messages?.[0]?.id

            const { error: outgoingError } = await supabase
              .from('whatsapp_messages')
              .insert({
                conversation_id: conversation.id,
                business_id: businessId,
                direction: 'outgoing',
                message_text: aiResponse,
                whatsapp_message_id: outgoingMessageId ?? null,
              })

            if (outgoingError) {
              console.error(
                'AI REPLY HISTORY SAVE ERROR:',
                outgoingError.message
              )
            }

            await supabase
              .from('whatsapp_conversations')
              .update({
                updated_at: new Date().toISOString(),
              })
              .eq('id', conversation.id)
              .eq('business_id', businessId)

            console.log('WHATSAPP AI REPLY SENT:', outgoingMessageId)
            console.log('WHATSAPP CONVERSATION MEMORY SAVED.')
         } catch (error) {
  const errorMessage =
    error instanceof Error ? error.message : String(error)

  console.error('WHATSAPP AI REPLY ERROR:', errorMessage)

  await supabase
    .from('whatsapp_ai_diagnostics')
    .insert({
      business_id: businessId,
      stage: 'automatic_reply',
      error_message: errorMessage,
    })

  throw error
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
