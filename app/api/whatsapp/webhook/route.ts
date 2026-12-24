import { createHmac, timingSafeEqual } from 'crypto'
import OpenAI from 'openai'
import { createClient } from '@supabase/supabase-js'
import { reconcilePendingWhatsAppStatus } from '../status-recovery'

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

async function readWebhookBody(
  request: Request,
  maxBytes = 1024 * 1024
): Promise<string> {
  const contentLength = Number(
    request.headers.get('content-length')
  )

  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error('PAYLOAD_TOO_LARGE')
  }

  if (!request.body) {
    throw new Error('EMPTY_PAYLOAD')
  }

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0

  try {
    while (true) {
      const { done, value } = await reader.read()

      if (done) break

      totalBytes += value.byteLength

      if (totalBytes > maxBytes) {
        await reader.cancel()
        throw new Error('PAYLOAD_TOO_LARGE')
      }

      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const combined = new Uint8Array(totalBytes)
  let offset = 0

  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }

  return new TextDecoder('utf-8', { fatal: true }).decode(combined)
}

export async function POST(request: Request) {
  try {
    let body: string

try {
  body = await readWebhookBody(request)
} catch (error) {
  if (error instanceof Error && error.message === 'PAYLOAD_TOO_LARGE') {
    return new Response('Payload too large', { status: 413 })
  }

  return new Response('Invalid or empty payload', { status: 400 })
}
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

    let data: any

try {
  data = JSON.parse(body)
} catch {
  return new Response('Invalid JSON', { status: 400 })
}

if (
  !data ||
  data.object !== 'whatsapp_business_account' ||
  !Array.isArray(data.entry)
) {
  return new Response('Invalid webhook structure', { status: 400 })
}
    const entries = data.entry

if (
  entries.length === 0 ||
  !entries.every(
    (entry: any) =>
      entry &&
      Array.isArray(entry.changes) &&
      entry.changes.every(
        (change: any) =>
          change &&
          typeof change === 'object' &&
          change.value &&
          typeof change.value === 'object'
      )
  )
) {
  return new Response('Invalid webhook entries', { status: 400 })
}

    const hasIncomingMessages = entries.some((entry: any) =>
      (entry.changes ?? []).some(
        (change: any) =>
          Array.isArray(change.value?.messages) &&
          change.value.messages.length > 0
      )
    )

    const hasStatuses = entries.some((entry: any) =>
      (entry.changes ?? []).some(
        (change: any) =>
          Array.isArray(change.value?.statuses) &&
          change.value.statuses.length > 0
      )
    )

    if (!hasIncomingMessages && !hasStatuses) {
      return Response.json({
        success: true,
        skipped: 'no_messages_or_statuses',
      })
    }

    const phoneNumberId =
      process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
    const supabaseUrl =
      process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const supabaseSecret =
      process.env.SUPABASE_SECRET_KEY?.trim()

    if (!phoneNumberId || !supabaseUrl || !supabaseSecret) {
      console.error('WhatsApp or Supabase configuration is incomplete.')
      return new Response('Server configuration error', { status: 500 })
    }

    const supabaseClientStart = Date.now()

    const supabase = createClient(supabaseUrl, supabaseSecret, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    const supabaseClientDurationMs =
      Date.now() - supabaseClientStart

    // Process delivery-status notifications.
    let statusesProcessed = 0

    for (const entry of entries) {
      for (const change of entry.changes ?? []) {
        const value = change.value

        if (
          value?.statuses?.length &&
          value.metadata?.phone_number_id !== phoneNumberId
        ) {
          console.error('Webhook phone number ID did not match.')

          return new Response('Unexpected WhatsApp phone number', {
            status: 403,
          })
        }

        for (const status of value?.statuses ?? []) {
          const messageId = status.id
          const newStatus = status.status

          if (
            !messageId ||
            !['sent', 'delivered', 'read', 'failed'].includes(newStatus)
          ) {
            continue
          }

          const timestampSeconds = Number(status.timestamp)

          const statusDate =
            Number.isFinite(timestampSeconds) && timestampSeconds > 0
              ? new Date(timestampSeconds * 1000).toISOString()
              : new Date().toISOString()

          const errorDetails = status.errors?.[0]

          const deliveryError =
            newStatus === 'failed'
              ? [
                  errorDetails?.title,
                  errorDetails?.message,
                  errorDetails?.error_data?.details,
                ]
                  .filter(Boolean)
                  .join(' | ') ||
                (errorDetails?.code
                  ? `WhatsApp error code: ${errorDetails.code}`
                  : 'WhatsApp reported a delivery failure.')
              : null

          const { data: existingMessage, error: lookupError } =
            await supabase
              .from('whatsapp_messages')
              .select('id, delivery_status, delivery_status_at')
              .eq('whatsapp_message_id', messageId)
              .eq('direction', 'outgoing')
              .maybeSingle()

          if (lookupError) {
            throw new Error(
              `Delivery status lookup failed: ${lookupError.message}`
            )
          }

          if (!existingMessage) {
  const pendingBusinessId =
    process.env.NEXAFLOW_WHATSAPP_BUSINESS_ID?.trim()

  if (!pendingBusinessId) {
    throw new Error('WhatsApp business configuration is missing.')
  }

  const { error: pendingError } = await supabase
    .from('whatsapp_pending_statuses')
    .upsert(
      {
        business_id: pendingBusinessId,
        whatsapp_message_id: messageId,
        delivery_status: newStatus,
        delivery_status_at: statusDate,
        delivery_error: deliveryError,
      },
      { onConflict: 'whatsapp_message_id' }
    )

 if (pendingError) {
  throw new Error(
    `Pending delivery status save failed: ${pendingError.message}`
  )
}

await reconcilePendingWhatsAppStatus(
  supabase,
  messageId,
  pendingBusinessId
)

console.log('Early WhatsApp delivery status saved:', messageId)
continue
}

          const statusRank: Record<string, number> = {
            sent: 1,
            failed: 2,
            delivered: 3,
            read: 4,
          }

          const currentStatus = existingMessage.delivery_status
          const currentRank = currentStatus
            ? statusRank[currentStatus] ?? 0
            : 0
          const newRank = statusRank[newStatus]

          const currentTimestamp = existingMessage.delivery_status_at
            ? new Date(existingMessage.delivery_status_at).getTime()
            : 0

          const incomingTimestamp = new Date(statusDate).getTime()

          // Ignore older or less advanced status notifications.
          if (
            currentStatus &&
            (newRank < currentRank ||
              (newRank === currentRank &&
                incomingTimestamp < currentTimestamp))
          ) {
            continue
          }

          const { error: updateError } = await supabase
            .from('whatsapp_messages')
            .update({
              delivery_status: newStatus,
              delivery_status_at: statusDate,
              delivery_error: deliveryError,
            })
            .eq('id', existingMessage.id)
            .eq('direction', 'outgoing')

          if (updateError) {
            throw new Error(
              `Delivery status update failed: ${updateError.message}`
            )
          }

          statusesProcessed++

          console.log(
            'WhatsApp delivery status updated:',
            newStatus
          )
        }
      }
    }

    // Status-only notifications do not need OpenAI or a WhatsApp send token.
    if (!hasIncomingMessages) {
      return Response.json({
        success: true,
        statusesProcessed,
      })
    }

    const apiKey = process.env.OPENAI_API_KEY?.trim()
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim()
    const userId = process.env.NEXAFLOW_TEST_USER_ID?.trim()
    const businessId =
      process.env.NEXAFLOW_WHATSAPP_BUSINESS_ID?.trim()

    if (!apiKey || !accessToken || !userId || !businessId) {
      console.error('WhatsApp AI configuration is incomplete.')
      return new Response('Server configuration error', { status: 500 })
    }

    const openai = new OpenAI({
      apiKey,
      timeout: 60000,
      maxRetries: 1,
    })

    for (const entry of entries) {
      for (const change of entry.changes ?? []) {
        const value = change.value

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

          if (
            message.type !== 'text' ||
            !customerNumber ||
            !customerMessage?.trim()
          ) {
            continue
          }

          try {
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

            const { error: incomingError } = await supabase
              .from('whatsapp_messages')
              .insert({
                conversation_id: conversation.id,
                business_id: businessId,
                direction: 'incoming',
                message_text: customerMessage.trim(),
                whatsapp_message_id: whatsappMessageId ?? null,
              })

            if (incomingError?.code === '23505') {
              console.log('Duplicate WhatsApp message skipped.')
              continue
            }

            if (incomingError) {
              throw new Error(
                `Incoming message save failed: ${incomingError.message}`
              )
            }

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

            if (conversation.handling_mode === 'human') {
              console.log('AI paused: human handling this conversation.')
              continue
            }

            const historyStartTime = Date.now()

            const { data: history, error: historyError } =
              await supabase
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

            const historyDurationMs =
              Date.now() - historyStartTime

            const transcript = (history ?? [])
              .reverse()
              .map((item) =>
                `${item.direction === 'incoming' ? 'Customer' : 'NexaFlow AI'}: ${item.message_text}`
              )
              .join('\n')

            const transcriptCharacters = transcript.length

            const aiStartTime = Date.now()

            const completion = await openai.responses.create({
              model: 'gpt-6-luna',
              instructions:
                'You are NexaFlow AI, a professional customer service assistant. Use the conversation history to remember what the customer has already said and maintain context. Respond naturally and conversationally. Avoid asking questions the customer has already answered. Keep replies concise. Never invent prices, promises, availability or business policies. If information is missing, ask one relevant follow-up question.',
              input: transcript,
              max_output_tokens: 300,
            })

            const aiDurationMs = Date.now() - aiStartTime
            const aiResponse = completion.output_text?.trim()

            if (!aiResponse) {
              throw new Error('OpenAI returned an empty response.')
            }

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
              console.log('AI reply cancelled: human handover detected.')
              continue
            }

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

            const whatsappSendDurationMs =
              Date.now() - whatsappSendStart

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
                'AI reply history save error:',
                outgoingError.message
              )
            }
            if (!outgoingError && outgoingMessageId) {
  try {
    await reconcilePendingWhatsAppStatus(
      supabase,
      outgoingMessageId,
      businessId
    )
  } catch (recoveryError) {
    console.error(
      'Pending WhatsApp status recovery failed:',
      recoveryError
    )
  }
}

            await supabase
              .from('whatsapp_conversations')
              .update({
                updated_at: new Date().toISOString(),
              })
              .eq('id', conversation.id)
              .eq('business_id', businessId)

            const diagnosticResults = await Promise.all([
              supabase.from('whatsapp_ai_diagnostics').insert({
                business_id: businessId,
                conversation_id: conversation.id,
                stage: 'supabase_client_creation',
                duration_ms: supabaseClientDurationMs,
              }),

              supabase.from('whatsapp_ai_diagnostics').insert({
                business_id: businessId,
                conversation_id: conversation.id,
                stage: 'history_retrieval_succeeded',
                duration_ms: historyDurationMs,
              }),

              supabase.from('whatsapp_ai_diagnostics').insert({
                business_id: businessId,
                conversation_id: conversation.id,
                stage: 'transcript_size',
                duration_ms: transcriptCharacters,
              }),

              supabase.from('whatsapp_ai_diagnostics').insert({
                business_id: businessId,
                conversation_id: conversation.id,
                stage: 'ai_generation_succeeded',
                duration_ms: aiDurationMs,
              }),

              supabase.from('whatsapp_ai_diagnostics').insert({
                business_id: businessId,
                conversation_id: conversation.id,
                stage: 'whatsapp_send_succeeded',
                duration_ms: whatsappSendDurationMs,
              }),
            ])

            for (const result of diagnosticResults) {
              if (result.error) {
                console.error(
                  'WhatsApp timing diagnostic save failed:',
                  result.error.message
                )
              }
            }

            console.log('WhatsApp AI reply sent:', outgoingMessageId)
          } catch (error) {
            const errorMessage =
              error instanceof Error ? error.message : String(error)

            console.error('WhatsApp AI reply error:', errorMessage)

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

    return Response.json({
      success: true,
      statusesProcessed,
    })
  } catch (error) {
    console.error('WhatsApp webhook error:', error)

    return new Response('Webhook error', { status: 500 })
  }
}