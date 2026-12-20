export async function reconcilePendingWhatsAppStatus(
  client: any,
  messageId: string,
  businessId: string
) {
  const { data: pending, error: pendingError } = await client
    .from('whatsapp_pending_statuses')
    .select('*')
    .eq('whatsapp_message_id', messageId)
    .eq('business_id', businessId)
    .is('processed_at', null)
    .maybeSingle()

  if (pendingError) {
    throw new Error(
      `Pending status lookup failed: ${pendingError.message}`
    )
  }

  if (!pending) return

  const { data: message, error: messageError } = await client
    .from('whatsapp_messages')
    .select('id, delivery_status, delivery_status_at')
    .eq('whatsapp_message_id', messageId)
    .eq('business_id', businessId)
    .eq('direction', 'outgoing')
    .maybeSingle()

  if (messageError) {
    throw new Error(
      `Outgoing message lookup failed: ${messageError.message}`
    )
  }

  if (!message) return

  const ranks: Record<string, number> = {
    sent: 1,
    failed: 2,
    delivered: 3,
    read: 4,
  }

  const currentRank = message.delivery_status
  ? ranks[message.delivery_status] ?? 0
  : 0
  const pendingRank = ranks[pending.delivery_status] ?? 0

  const currentTime = message.delivery_status_at
    ? new Date(message.delivery_status_at).getTime()
    : 0

  const pendingTime = new Date(
    pending.delivery_status_at
  ).getTime()

  if (
    pendingRank > currentRank ||
    (pendingRank === currentRank && pendingTime >= currentTime)
  ) {
    const { error: updateError } = await client
      .from('whatsapp_messages')
      .update({
        delivery_status: pending.delivery_status,
        delivery_status_at: pending.delivery_status_at,
        delivery_error: pending.delivery_error,
      })
      .eq('id', message.id)
      .eq('business_id', businessId)

    if (updateError) {
      throw new Error(
        `Delivery status reconciliation failed: ${updateError.message}`
      )
    }
  }

  const { error: processedError } = await client
    .from('whatsapp_pending_statuses')
    .update({
      processed_at: new Date().toISOString(),
    })
    .eq('id', pending.id)
    .is('processed_at', null)

  if (processedError) {
    throw new Error(
      `Pending status completion failed: ${processedError.message}`
    )
  }
}