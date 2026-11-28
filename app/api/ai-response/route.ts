import { NextResponse } from 'next/server'
import OpenAI from 'openai'
import { createClient } from '@supabase/supabase-js'

export async function POST(request: Request) {
  try {
    // Verify the signed-in user
    const authorization = request.headers.get('authorization')

    if (!authorization?.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Please sign in.' },
        { status: 401 }
      )
    }

    const token = authorization.slice(7)

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    )

    const { data, error: authError } =
      await supabase.auth.getUser(token)

    if (authError || !data.user) {
      console.error('OPENAI AUTH ERROR:', authError?.message)

      return NextResponse.json(
        { error: 'Your session is invalid. Please sign in again.' },
        { status: 401 }
      )
    }

    // Validate customer enquiry
    const body = await request.json()

    const enquiry =
      typeof body.enquiry === 'string'
        ? body.enquiry.trim()
        : ''

    if (!enquiry) {
      return NextResponse.json(
        { error: 'Please provide a customer enquiry.' },
        { status: 400 }
      )
    }

    if (enquiry.length > 5000) {
      return NextResponse.json(
        { error: 'The enquiry is too long. Please shorten it.' },
        { status: 400 }
      )
    }

    // Check OpenAI API key
    const apiKey = process.env.OPENAI_API_KEY

    if (!apiKey) {
      return NextResponse.json(
        { error: 'OpenAI API key is missing.' },
        { status: 500 }
      )
    }

    // Connect to OpenAI
    const ai = new OpenAI({
      apiKey,
      timeout: 30000,
      maxRetries: 0,
    })

    // Generate a customer service response
    const completion = await ai.chat.completions.create({
      model: 'gpt-6-luna',
      reasoning_effort: 'none',
      max_completion_tokens: 300,
      messages: [
        {
          role: 'system',
          content:
            'You are NexaFlow AI, a professional customer service assistant. Write friendly, helpful and professional replies to customer enquiries. Keep replies concise and natural. Address the customer’s actual question. Never invent prices, promises, availability or business policies. If important information is missing, ask one relevant follow-up question.',
        },
        {
          role: 'user',
          content: enquiry,
        },
      ],
    })

    const reply =
      completion.choices[0]?.message?.content?.trim()

    if (!reply) {
      throw new Error('OpenAI returned an empty response.')
    }

    return NextResponse.json({ reply })

  } catch (error) {
    console.error('OPENAI RESPONSE ERROR:', error)

    const message =
      error instanceof Error ? error.message : ''

    let safeMessage =
      'OpenAI could not complete the request. Please try again.'

    if (/timeout/i.test(message)) {
      safeMessage =
        'The AI response took too long. Please try again.'
    } else if (/401|unauthorized/i.test(message)) {
      safeMessage =
        'OpenAI authentication failed. Please check the API key.'
    } else if (/429|rate limit|quota/i.test(message)) {
      safeMessage =
        'OpenAI usage limit reached. Please check your API billing.'
    } else if (/503|500|unavailable/i.test(message)) {
      safeMessage =
        'OpenAI is temporarily unavailable. Please try again shortly.'
    }

    return NextResponse.json(
      { error: safeMessage },
      { status: 500 }
    )
  }
}