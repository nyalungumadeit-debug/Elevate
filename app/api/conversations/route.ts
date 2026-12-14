import { NextResponse } from 'next/server'
import { createClient, type User } from '@supabase/supabase-js'

type AuthResult =
  | { user: User; error: null }
  | { user: null; error: string }

const PAGE_SIZE = 50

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
    return { user: null, error: 'Authentication failed.' }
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
  const requestedBusinessId =
    request.headers.get('x-business-id')?.trim() ?? ''

  if (requestedBusinessId && !isValidUuid(requestedBusinessId)) {
    return {
      error: 'Invalid business selection.',
      status: 400 as const,
    }
  }

  const { data: memberships, error } = await admin
    .from('business_members')
    .select('business_id')
    .eq('user_id', userId)

  if (error) {
    console.error('BUSINESS MEMBERSHIP LOOKUP ERROR:', error)

    return {
      error: 'Unable to verify business membership.',
      status: 500 as const,
    }
  }

  if (!memberships?.length) {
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

    return { businessId: membership.business_id }
  }

  if (memberships.length === 1) {
    return { businessId: memberships[0].business_id }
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

    // Retrieve all messages for one selected conversation.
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
        .order('id', { ascending: true })

      if (messagesError) {
        console.error('CONVERSATION MESSAGES ERROR:', messagesError)

        return NextResponse.json(
          { error: 'Unable to retrieve conversation messages.' },
          { status: 500 }
        )
      }

      return NextResponse.json({ messages: messages ?? [] })
    }

    // Retrieve the requested conversation page.
    const pageValue = searchParams.get('page') ?? '1'
    const page = Number(pageValue)

    if (
      !/^\d+$/.test(pageValue) ||
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > 1000000
    ) {
      return NextResponse.json(
        { error: 'Invalid conversation page.' },
        { status: 400 }
      )
    }

    const { data, error } = await admin.rpc(
      'get_whatsapp_conversation_page',
      {
        p_business_id: selected.businessId,
        p_page: page,
        p_page_size: PAGE_SIZE,
      }
    )

    if (error) {
      console.error('CONVERSATION PAGINATION ERROR:', error)

      return NextResponse.json(
        { error: 'Unable to retrieve conversations.' },
        { status: 500 }
      )
    }

    if (!data || typeof data !== 'object') {
      return NextResponse.json(
        { error: 'Invalid conversation data returned.' },
        { status: 500 }
      )
    }

    const result = data as {
      totalCount?: number
      conversations?: unknown[]
    }

    const totalCount = Number(result.totalCount ?? 0)
    const conversations = result.conversations

    if (
      !Number.isSafeInteger(totalCount) ||
      totalCount < 0 ||
      !Array.isArray(conversations)
    ) {
      return NextResponse.json(
        { error: 'Invalid conversation data returned.' },
        { status: 500 }
      )
    }

    const totalPages = Math.ceil(totalCount / PAGE_SIZE)

    return NextResponse.json({
      conversations,
      pagination: {
        page,
        pageSize: PAGE_SIZE,
        totalCount,
        totalPages,
        hasPrevious: page > 1,
        hasNext: page < totalPages,
      },
    })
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

    if (
      Object.keys(input).length !== 2 ||
      !Object.hasOwn(input, 'conversationId') ||
      !Object.hasOwn(input, 'action')
    ) {
      return NextResponse.json(
        { error: 'Invalid conversation action.' },
        { status: 400 }
      )
    }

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