import { NextResponse } from 'next/server'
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

    // 1. Generate the AI response
    let aiResponse: string | null = null
    let aiError: string | null = null

    try {
      const apiKey = process.env.OPENAI_API_KEY?.trim()

      if (!apiKey) {
        throw new Error('OPENAI_API_KEY is missing from .env.local.')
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
        input: `Customer name: ${name.trim()}\nCustomer enquiry: ${enquiry.trim()}`,
        max_output_tokens: 300,
      })

      aiResponse = completion.output_text?.trim() || null

      console.log('OPENAI RESPONSE STATUS:', completion.status)
      console.log('OPENAI INCOMPLETE DETAILS:', completion.incomplete_details)

      if (!aiResponse) {
        throw new Error('OpenAI returned an empty response.')
      }
    } catch (error) {
      aiError = error instanceof Error
        ? error.message
        : 'AI response generation failed.'

      console.error('OPENAI GENERATION ERROR DETAILS:', aiError)
    }

    // 2. Save the lead and AI response in Supabase
    const { data: lead, error: insertError } = await auth.supabase
      .from('leads')
      .insert([{
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        enquiry: enquiry.trim(),
        ai_response: aiResponse,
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

    // 3. Automatically create a pending follow-up
    let followUpCreated = false
    let followUpError: string | null = null

    const { data: followUp, error: followUpInsertError } =
      await auth.supabase
        .from('lead_follow_ups')
        .insert([{
          user_id: auth.user.id,
          lead_id: lead.id,
          status: 'Pending',
        }])
        .select()
        .single()

    if (followUpInsertError) {
      followUpError = followUpInsertError.message
      console.error('FOLLOW-UP CREATION ERROR:', followUpError)
    } else {
      followUpCreated = Boolean(followUp)
      console.log('FOLLOW-UP CREATED:', followUp?.id)
    }

    // 4. Send the AI response to your Resend test email
    let emailSent = false
    let emailError: string | null = null

    if (aiResponse) {
      try {
        const resendKey = process.env.RESEND_API_KEY?.trim()
        const testEmail = process.env.RESEND_TEST_EMAIL?.trim()

        if (!resendKey) {
          throw new Error('RESEND_API_KEY is missing from .env.local.')
        }

        if (!testEmail) {
          throw new Error('RESEND_TEST_EMAIL is missing from .env.local.')
        }

        const resend = new Resend(resendKey)

        const result = await resend.emails.send({
          from: 'NexaFlow AI <onboarding@resend.dev>',
          to: [testEmail],
          subject: `AI response for ${name.trim()}`,
          text: `Hello ${name.trim()},

Thank you for your enquiry.

Your enquiry:
${enquiry.trim()}

Our AI-generated response:
${aiResponse}

Kind regards,
NexaFlow AI`,
        })

        if (result.error) {
          throw new Error(result.error.message)
        }

        emailSent = true
        console.log('RESEND EMAIL ACCEPTED:', result.data?.id)
      } catch (error) {
        emailError = error instanceof Error
          ? error.message
          : 'Email sending failed.'

        console.error('RESEND EMAIL ERROR:', emailError)
      }
    } else {
      emailError = 'Email not sent because AI response generation failed.'
    }

    // 5. Send the AI response to your own WhatsApp test number
    let whatsappSent = false
    let whatsappError: string | null = null

    if (aiResponse) {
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
          console.error(
            'WHATSAPP API ERROR DETAILS:',
            JSON.stringify(whatsappData.error, null, 2)
          )

          const details = whatsappData.error

          whatsappError = [
            `HTTP ${whatsappResult.status}`,
            `Code: ${details?.code ?? 'unknown'}`,
            `Subcode: ${details?.error_subcode ?? 'none'}`,
            `Message: ${details?.message ?? 'Unknown WhatsApp error'}`,
            `Type: ${details?.type ?? 'unknown'}`,
          ].join(' | ')

          throw new Error(whatsappError)
        }

        whatsappSent = true
        console.log(
          'WHATSAPP MESSAGE ACCEPTED:',
          whatsappData.messages?.[0]?.id
        )
      } catch (error) {
        whatsappError = error instanceof Error
          ? error.message
          : 'WhatsApp sending failed.'

        console.error('WHATSAPP ERROR:', whatsappError)
      }
    } else {
      whatsappError = 'WhatsApp message not sent because AI generation failed.'
    }

    // 6. Return clear results
    return NextResponse.json(
      {
        message: 'Lead saved successfully.',
        lead,
        aiGenerated: Boolean(aiResponse),
        aiError,
        followUpCreated,
        followUpError,
        emailSent,
        emailError,
        whatsappSent,
        whatsappError,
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