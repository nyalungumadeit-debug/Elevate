import { after, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import OpenAI from 'openai'
import { Resend } from 'resend'

function getSupabaseClient(token: string) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()

  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Supabase configuration is missing.')
  }

  return createClient(supabaseUrl, supabaseKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  })
}

async function getAuthenticatedUser(request: Request) {
  const authorization = request.headers.get('authorization')

  if (!authorization?.startsWith('Bearer ')) {
    return { user: null, error: 'Please sign in.', supabase: null }
  }

  const token = authorization.slice(7)
  const supabase = getSupabaseClient(token)

  const { data, error } = await supabase.auth.getUser(token)

  if (error || !data.user) {
    console.error('SUPABASE AUTH ERROR:', error?.message)

    return {
      user: null,
      error: error?.message || 'Authentication failed.',
      supabase: null,
    }
  }

  return {
    user: data.user,
    error: null,
    supabase,
  }
}

export async function GET(request: Request) {
  try {
    const auth = await getAuthenticatedUser(request)

    if (auth.error || !auth.user || !auth.supabase) {
      return NextResponse.json(
        { error: auth.error },
        { status: 401 }
      )
    }

    const { data: leads, count, error } = await auth.supabase
      .from('leads')
      .select(
        'id, name, email, phone, enquiry, status, ai_response, created_at',
        { count: 'exact' }
      )
      .eq('user_id', auth.user.id)
      .order('created_at', { ascending: false })

    if (error) {
      console.error('LEAD FETCH ERROR:', error.message)

      return NextResponse.json(
        { error: error.message },
        { status: 500 }
      )
    }

    return NextResponse.json({
      totalLeads: count ?? 0,
      leads: leads ?? [],
    })
  } catch (error) {
    console.error('LEAD GET ERROR:', error)

    return NextResponse.json(
      {
        error: error instanceof Error
          ? error.message
          : 'Unable to retrieve leads.',
      },
      { status: 500 }
    )
  }
}

async function processLeadInBackground(
  supabase: ReturnType<typeof getSupabaseClient>,
  lead: {
    id: string
    name: string
    email: string
    phone: string
    enquiry: string
  }
) {
  let aiResponse: string

  try {
    const apiKey = process.env.OPENAI_API_KEY?.trim()

    if (!apiKey) {
      throw new Error('OPENAI_API_KEY is missing.')
    }

    const openai = new OpenAI({
      apiKey,
      timeout: 60000,
      maxRetries: 1,
    })

    const completion = await openai.responses.create({
      model: 'gpt-6-luna',
      instructions:
        'You are NexaFlow AI, a professional customer service assistant. Write friendly, helpful and professional replies to customer enquiries. Address the customer by their name. Keep replies concise. Never invent prices, promises, availability or business policies. If information is missing, ask one relevant follow-up question.',
      input: `Customer name: ${lead.name}\nCustomer enquiry: ${lead.enquiry}`,
      max_output_tokens: 300,
    })

    aiResponse = completion.output_text?.trim() || ''

    if (!aiResponse) {
      throw new Error('OpenAI returned an empty response.')
    }

    const { error: updateError } = await supabase
      .from('leads')
      .update({ ai_response: aiResponse })
      .eq('id', lead.id)

    if (updateError) {
      throw new Error(
        `Unable to save AI response: ${updateError.message}`
      )
    }

    console.log('AI RESPONSE SAVED FOR LEAD:', lead.id)
  } catch (error) {
    console.error(
      'BACKGROUND AI GENERATION ERROR:',
      error instanceof Error ? error.message : error
    )
    return
  }

  try {
    const resendKey = process.env.RESEND_API_KEY?.trim()
    const testEmail = process.env.RESEND_TEST_EMAIL?.trim()

    if (!resendKey || !testEmail) {
      throw new Error('Resend configuration is incomplete.')
    }

    const resend = new Resend(resendKey)

    const result = await resend.emails.send({
      from: 'NexaFlow AI <onboarding@resend.dev>',
      to: [testEmail],
      subject: `AI response for ${lead.name}`,
      text: `Hello ${lead.name},

Thank you for your enquiry.

Your enquiry:
${lead.enquiry}

Our AI-generated response:
${aiResponse}

Kind regards,
NexaFlow AI`,
    })

    if (result.error) {
      throw new Error(result.error.message)
    }

    console.log('RESEND EMAIL ACCEPTED:', result.data?.id)
  } catch (error) {
    console.error(
      'BACKGROUND EMAIL ERROR:',
      error instanceof Error ? error.message : error
    )
  }

  try {
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim()
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
    const testRecipient = process.env.WHATSAPP_TEST_RECIPIENT?.trim()

    if (!accessToken || !phoneNumberId || !testRecipient) {
      throw new Error('WhatsApp configuration is incomplete.')
    }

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
          to: testRecipient,
          type: 'text',
          text: { body: aiResponse },
        }),
      }
    )

    const responseText = await whatsappResult.text()

    let whatsappData: any

    try {
      whatsappData = JSON.parse(responseText)
    } catch {
      throw new Error(
        `WhatsApp returned an unexpected response (HTTP ${whatsappResult.status}).`
      )
    }

    if (!whatsappResult.ok) {
      throw new Error(
        `WhatsApp error: ${whatsappData.error?.message || 'Unknown error'}`
      )
    }

    console.log(
      'WHATSAPP MESSAGE ACCEPTED:',
      whatsappData.messages?.[0]?.id
    )
  } catch (error) {
    console.error(
      'BACKGROUND WHATSAPP ERROR:',
      error instanceof Error ? error.message : error
    )
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const { name, email, phone, enquiry } = body

    if (
      typeof name !== 'string' || !name.trim() ||
      typeof email !== 'string' || !email.trim() ||
      typeof phone !== 'string' || !phone.trim() ||
      typeof enquiry !== 'string' || !enquiry.trim()
    ) {
      return NextResponse.json(
        { error: 'All lead fields are required.' },
        { status: 400 }
      )
    }

    const auth = await getAuthenticatedUser(request)

    if (auth.error || !auth.user || !auth.supabase) {
      return NextResponse.json(
        { error: auth.error },
        { status: 401 }
      )
    }

    const { data: lead, error: insertError } = await auth.supabase
      .from('leads')
      .insert([{
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        enquiry: enquiry.trim(),
        ai_response: null,
        user_id: auth.user.id,
      }])
      .select(
        'id, name, email, phone, enquiry, status, ai_response, created_at'
      )
      .single()

    if (insertError) {
      console.error('SUPABASE INSERT ERROR:', insertError)

      return NextResponse.json(
        { error: insertError.message, code: insertError.code },
        { status: 500 }
      )
    }

    // Create the follow-up and process the AI response after returning success.
    after(async () => {
      const followUpTask = auth.supabase!
        .from('lead_follow_ups')
        .insert([{
          user_id: auth.user!.id,
          lead_id: lead.id,
          status: 'Pending',
        }])
        .then(({ error }) => {
          if (error) {
            console.error('FOLLOW-UP CREATION ERROR:', error.message)
          } else {
            console.log('FOLLOW-UP CREATED FOR LEAD:', lead.id)
          }
        })

      await Promise.all([
        followUpTask,
        processLeadInBackground(auth.supabase!, lead),
      ])
    })

    return NextResponse.json(
      {
        message: 'Lead saved successfully. AI response is being generated.',
        lead,
        aiGenerated: false,
        aiPending: true,
        followUpPending: true,
      },
      { status: 201 }
    )
  } catch (error) {
    console.error('LEAD API ERROR:', error)

    return NextResponse.json(
      {
        error: error instanceof Error
          ? error.message
          : 'Unable to save lead.',
      },
      { status: 500 }
    )
  }
}