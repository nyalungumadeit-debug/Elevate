import { NextResponse } from 'next/server'
import { createHash, timingSafeEqual } from 'crypto'
import { createClient } from '@supabase/supabase-js'
import OpenAI from 'openai'

export const maxDuration = 60

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const key = process.env.SUPABASE_SECRET_KEY?.trim()

  if (!url || !key) {
    throw new Error('Supabase server configuration is missing.')
  }

  return createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  })
}

function isValidUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

function hashSecret(secret: string) {
  return createHash('sha256').update(secret, 'utf8').digest()
}

function verifySecret(suppliedSecret: string, storedHash: string) {
  if (!/^[a-f0-9]{64}$/i.test(storedHash)) {
    return false
  }

  const suppliedHash = hashSecret(suppliedSecret)
  const expectedHash = Buffer.from(storedHash, 'hex')

  return (
    suppliedHash.length === expectedHash.length &&
    timingSafeEqual(suppliedHash, expectedHash)
  )
}

function categoriseEnquiry(text: string) {
  const value = text.toLowerCase()

  if (/complaint|unhappy|poor service|refund|unacceptable/.test(value)) {
    return 'Complaint'
  }

  if (/support|problem|issue|broken|repair|help|not working|fault/.test(value)) {
    return 'Support'
  }

  if (/price|quote|buy|purchase|sales|cost|order|interested/.test(value)) {
    return 'Sales'
  }

  return 'General Question'
}

async function analyseLead(lead: {
  name: string
  email: string
  enquiry: string
  subject: string
}) {
  const apiKey = process.env.OPENAI_API_KEY?.trim()

  if (!apiKey) {
    throw new Error('OpenAI configuration is missing.')
  }

  const openai = new OpenAI({
    apiKey,
    timeout: 45000,
    maxRetries: 1,
  })

  const result = await openai.responses.create({
    model: 'gpt-6-luna',
    instructions: `You are NexaFlow AI, an expert customer service assistant.

Return ONLY valid JSON with these exact fields:
priority, main_problem, recommended_action, summary, category, customer_response.

Priority must be Low, Medium or High.
Category must be Sales, Support, Complaint or General Question.

The customer_response must be friendly, professional and concise.
Address the customer by name.
Never invent prices, promises, availability or business policies.
If information is missing, ask one relevant question.
Do not invent facts in the analysis.`,
    input: `Customer: ${lead.name}
Email: ${lead.email}
Subject: ${lead.subject}
Enquiry: ${lead.enquiry}`,
    max_output_tokens: 600,
  })

  const output = result.output_text?.trim()

  if (!output) {
    throw new Error('OpenAI returned an empty analysis.')
  }

  const analysis = JSON.parse(output)

  const priorities = ['Low', 'Medium', 'High']
  const categories = [
    'Sales',
    'Support',
    'Complaint',
    'General Question',
  ]

  if (
    !priorities.includes(analysis.priority) ||
    !categories.includes(analysis.category) ||
    typeof analysis.main_problem !== 'string' ||
    typeof analysis.recommended_action !== 'string' ||
    typeof analysis.summary !== 'string' ||
    typeof analysis.customer_response !== 'string'
  ) {
    throw new Error('OpenAI returned an invalid analysis format.')
  }

  return analysis
}

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get('authorization')
    const suppliedSecret = authorization?.startsWith('Bearer ')
      ? authorization.slice(7).trim()
      : ''

    if (!suppliedSecret || suppliedSecret.length > 500) {
      return NextResponse.json(
        { error: 'Unauthorised request.' },
        { status: 401 }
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

    const businessId =
      typeof input.businessId === 'string'
        ? input.businessId.trim()
        : ''

    if (!isValidUuid(businessId)) {
      return NextResponse.json(
        { error: 'Invalid business ID.' },
        { status: 400 }
      )
    }

    const supabase = getAdminClient()

    const { data: integration, error: integrationError } = await supabase
      .from('business_integrations')
      .select('business_id, google_forms_secret_hash, google_forms_enabled')
      .eq('business_id', businessId)
      .eq('google_forms_enabled', true)
      .maybeSingle()

    if (integrationError) {
      console.error('Google Forms integration lookup failed:', integrationError.message)

      return NextResponse.json(
        { error: 'Unable to verify the integration.' },
        { status: 500 }
      )
    }

    if (
      !integration ||
      !integration.google_forms_secret_hash ||
      !verifySecret(suppliedSecret, integration.google_forms_secret_hash)
    ) {
      return NextResponse.json(
        { error: 'Unauthorised request.' },
        { status: 401 }
      )
    }

    const { data: owners, error: ownerError } = await supabase
      .from('business_members')
      .select('user_id')
      .eq('business_id', businessId)
      .eq('role', 'owner')

    if (ownerError) {
      console.error('Google Forms business owner lookup failed:', ownerError.message)

      return NextResponse.json(
        { error: 'Unable to verify the business owner.' },
        { status: 500 }
      )
    }

    if (!owners || owners.length !== 1 || !owners[0].user_id) {
      console.error('Google Forms integration requires exactly one business owner.')

      return NextResponse.json(
        { error: 'Business ownership configuration is invalid.' },
        { status: 500 }
      )
    }

    const userId = owners[0].user_id

    const name = typeof input.name === 'string' ? input.name.trim() : ''
    const email = typeof input.email === 'string' ? input.email.trim() : ''
    const phone = typeof input.phone === 'string' ? input.phone.trim() : ''
    const subject = typeof input.subject === 'string' ? input.subject.trim() : ''
    const enquiry = typeof input.description === 'string'
      ? input.description.trim()
      : ''
    const responseId = typeof input.responseId === 'string'
      ? input.responseId.trim()
      : ''
    const submittedAt = typeof input.timestamp === 'string'
      ? input.timestamp
      : null

    if (
      !name ||
      !email ||
      !phone ||
      !enquiry ||
      !responseId ||
      name.length > 200 ||
      email.length > 320 ||
      phone.length > 50 ||
      subject.length > 500 ||
      enquiry.length > 5000 ||
      responseId.length > 300
    ) {
      return NextResponse.json(
        { error: 'Invalid or incomplete enquiry details.' },
        { status: 400 }
      )
    }

    if (input.isDuplicate === true) {
      return NextResponse.json({
        success: true,
        duplicate: true,
        message: 'This customer enquiry was identified as a duplicate and was not imported.',
      })
    }

    const category = categoriseEnquiry(`${subject} ${enquiry}`)

    const { data: lead, error: insertError } = await supabase
      .from('leads')
      .insert({
        user_id: userId,
        business_id: businessId,
        name,
        email,
        phone,
        enquiry,
        enquiry_subject: subject,
        enquiry_category: category,
        duplicate_status: 'New Enquiry',
        source: 'google_forms',
        google_form_response_id: responseId,
        form_submitted_at: submittedAt,
        ai_response: null,
      })
      .select('id')
      .single()

    if (insertError) {
      if (insertError.code === '23505') {
        return NextResponse.json({
          success: true,
          duplicate: true,
          message: 'This Google Form response was already imported.',
        })
      }

      console.error('GOOGLE FORM LEAD INSERT ERROR:', insertError.message)

      return NextResponse.json(
        { error: 'Unable to save the enquiry.' },
        { status: 500 }
      )
    }

    const { error: followUpError } = await supabase
      .from('lead_follow_ups')
      .insert({
        user_id: userId,
        business_id: businessId,
        lead_id: lead.id,
        status: 'Pending',
      })

    if (followUpError) {
      console.error('GOOGLE FORM FOLLOW-UP ERROR:', followUpError.message)
    }

    try {
      const analysis = await analyseLead({
        name,
        email,
        enquiry,
        subject,
      })

      const { error: updateError } = await supabase
        .from('leads')
        .update({
          ai_response: analysis.customer_response,
          ai_priority: analysis.priority,
          ai_main_problem: analysis.main_problem,
          ai_recommended_action: analysis.recommended_action,
          ai_summary: analysis.summary,
          ai_category: analysis.category,
        })
        .eq('id', lead.id)
        .eq('business_id', businessId)

      if (updateError) {
        throw updateError
      }

      return NextResponse.json(
        {
          success: true,
          duplicate: false,
          message: 'Enquiry imported and analysed successfully.',
          leadId: lead.id,
          aiAnalysis: {
            priority: analysis.priority,
            main_problem: analysis.main_problem,
            recommended_action: analysis.recommended_action,
            summary: analysis.summary,
            category: analysis.category,
          },
        },
        { status: 201 }
      )
    } catch (error) {
      console.error(
        'GOOGLE FORM AI ANALYSIS ERROR:',
        error instanceof Error ? error.message : error
      )

      return NextResponse.json(
        {
          success: true,
          duplicate: false,
          message: 'Enquiry imported, but AI analysis could not be completed.',
          leadId: lead.id,
          aiError: true,
        },
        { status: 201 }
      )
    }
  } catch (error) {
    console.error('GOOGLE FORMS WEBHOOK ERROR:', error)

    return NextResponse.json(
      { error: 'Unable to process the Google Form submission.' },
      { status: 500 }
    )
  }
}