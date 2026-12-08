import { NextResponse } from 'next/server'
import { createClient, type User } from '@supabase/supabase-js'

type AuthResult =
  | { user: User; error: null }
  | { user: null; error: string }

function isValidUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

function getAuthClient(token: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()

  if (!url || !anonKey) {
    throw new Error('Supabase configuration is missing.')
  }

  return createClient(url, anonKey, {
    global: {
      headers: { Authorization: `Bearer ${token}` },
    },
  })
}

async function getAuthenticatedUser(
  request: Request
): Promise<AuthResult> {
  const authorization = request.headers.get('authorization')

  if (!authorization?.startsWith('Bearer ')) {
    return { user: null, error: 'Please sign in.' }
  }

  const token = authorization.slice(7).trim()

  if (!token) {
    return { user: null, error: 'Please sign in.' }
  }

  const supabase = getAuthClient(token)
  const { data, error } = await supabase.auth.getUser(token)

  if (error || !data.user) {
    return {
      user: null,
      error: 'Authentication failed.',
    }
  }

  return { user: data.user, error: null }
}

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim()

  if (!url || !secretKey) {
    throw new Error('Supabase server configuration is missing.')
  }

  return createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  })
}

async function getSelectedBusiness(
  request: Request,
  userId: string,
  admin: ReturnType<typeof getAdminClient>
) {
  const requestedBusinessId = request.headers.get('x-business-id')

  const { data: memberships, error } = await admin
    .from('business_members')
    .select('business_id')
    .eq('user_id', userId)

  if (error || !memberships?.length) {
    return {
      error: 'No business membership found.',
      status: 403 as const,
    }
  }

  if (requestedBusinessId) {
    const membership = memberships.find(
      item => item.business_id === requestedBusinessId
    )

    if (!membership) {
      return {
        error: 'You do not have access to this business.',
        status: 403 as const,
      }
    }

    return {
      businessId: membership.business_id,
    }
  }

  if (memberships.length === 1) {
    return {
      businessId: memberships[0].business_id,
    }
  }

  return {
    error: 'Please select a business before continuing.',
    status: 400 as const,
  }
}

export async function GET(request: Request) {
  try {
    const auth = await getAuthenticatedUser(request)

    if (!auth.user) {
      return NextResponse.json(
        { error: auth.error },
        { status: 401 }
      )
    }

    const admin = getAdminClient()

    const selected = await getSelectedBusiness(
      request,
      auth.user.id,
      admin
    )

    if ('error' in selected) {
      return NextResponse.json(
        { error: selected.error },
        { status: selected.status }
      )
    }

    const { searchParams } = new URL(request.url)
    const conversationId = searchParams.get('conversationId')

    if (conversationId !== null) {
      if (!isValidUuid(conversationId)) {
        return NextResponse.json(
          { error: 'Invalid conversation ID.' },
          { status: 400 }
        )
      }

      const { data: conversation, error: conversationError } =
        await admin
          .from('whatsapp_conversations')
          .select('id, business_id')
          .eq('id', conversationId)
          .eq('business_id', selected.businessId)
          .maybeSingle()

      if (conversationError) {
        console.error('CONVERSATION LOOKUP ERROR:', conversationError)

        return NextResponse.json(
          { error: 'Unable to retrieve conversation.' },
          { status: 500 }
        )
      }

      if (!conversation) {
        return NextResponse.json(
          { error: 'Conversation not found.' },
          { status: 404 }
        )
      }

      const { data: messages, error: messagesError } = await admin
        .from('whatsapp_messages')
        .select('id, conversation_id, direction, message_text, created_at')
        .eq('conversation_id', conversationId)
        .eq('business_id', selected.businessId)
        .order('created_at', { ascending: true })

      if (messagesError) {
        console.error('CONVERSATION MESSAGES ERROR:', messagesError)

        return NextResponse.json(
          { error: 'Unable to retrieve conversation messages.' },
          { status: 500 }
        )
      }

      return NextResponse.json({ messages: messages ?? [] })
    }

    const { data: conversations, error: conversationsError } =
      await admin
        .from('whatsapp_conversations')
        .select(
          'id, user_id, business_id, customer_phone, created_at, updated_at, handling_mode'
        )
        .eq('business_id', selected.businessId)
        .order('updated_at', { ascending: false })

    if (conversationsError) {
      console.error('CONVERSATIONS QUERY ERROR:', conversationsError)

      return NextResponse.json(
        { error: 'Unable to retrieve conversations.' },
        { status: 500 }
      )
    }

    if (!conversations?.length) {
      return NextResponse.json({ conversations: [] })
    }

    const conversationIds = conversations.map(item => item.id)

    const { data: messages, error: messagesError } = await admin
      .from('whatsapp_messages')
      .select('id, conversation_id, direction, message_text, created_at')
      .in('conversation_id', conversationIds)
      .eq('business_id', selected.businessId)
      .order('created_at', { ascending: false })
      .limit(500)

    if (messagesError) {
      console.error('CONVERSATION MESSAGES ERROR:', messagesError)

      return NextResponse.json(
        { error: 'Unable to retrieve conversation messages.' },
        { status: 500 }
      )
    }

    const latestMessages = new Map<string, (typeof messages)[number]>()
    const messageCounts = new Map<string, number>()

    for (const message of messages ?? []) {
      const id = message.conversation_id

      if (!latestMessages.has(id)) {
        latestMessages.set(id, message)
      }

      messageCounts.set(id, (messageCounts.get(id) ?? 0) + 1)
    }

    const result = conversations.map(conversation => ({
      ...conversation,
      latestMessage: latestMessages.get(conversation.id) ?? null,
      messageCount: messageCounts.get(conversation.id) ?? 0,
    }))

    return NextResponse.json({ conversations: result })
  } catch (error) {
    console.error('CONVERSATIONS API ERROR:', error)

    return NextResponse.json(
      { error: 'Unable to load conversations.' },
      { status: 500 }
    )
  }
}

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedUser(request)

    if (!auth.user) {
      return NextResponse.json(
        { error: auth.error },
        { status: 401 }
      )
    }

    const admin = getAdminClient()

    const selected = await getSelectedBusiness(
      request,
      auth.user.id,
      admin
    )

    if ('error' in selected) {
      return NextResponse.json(
        { error: selected.error },
        { status: selected.status }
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
    const action = input.action

    if (
      typeof conversationId !== 'string' ||
      !isValidUuid(conversationId) ||
      action !== 'resume_ai'
    ) {
      return NextResponse.json(
        { error: 'Invalid conversation action.' },
        { status: 400 }
      )
    }

    const { data: conversation, error } = await admin
      .from('whatsapp_conversations')
      .update({
        handling_mode: 'ai',
        updated_at: new Date().toISOString(),
      })
      .eq('id', conversationId)
      .eq('business_id', selected.businessId)
      .select('id, handling_mode')
      .maybeSingle()

    if (error) {
      console.error('RESUME AI DATABASE ERROR:', error)

      return NextResponse.json(
        { error: 'Unable to resume AI handling.' },
        { status: 500 }
      )
    }

    if (!conversation) {
      return NextResponse.json(
        { error: 'Conversation not found.' },
        { status: 404 }
      )
    }

    return NextResponse.json({
      success: true,
      conversation,
    })
  } catch (error) {
    console.error('RESUME AI ERROR:', error)

    return NextResponse.json(
      { error: 'Unable to resume AI handling.' },
      { status: 500 }
    )
  }
}