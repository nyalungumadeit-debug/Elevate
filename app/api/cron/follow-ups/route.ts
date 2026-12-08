import { connection } from 'next/server'
import { NextResponse } from 'next/server'
import { unstable_rethrow } from 'next/navigation'
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }

    return entities[character]
  })
}

export async function GET(request: Request) {
  try {
    await connection()

    const authHeader = request.headers.get('authorization')
    const cronSecret = process.env.CRON_SECRET

    if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      )
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    const resendApiKey = process.env.RESEND_API_KEY

    if (!supabaseUrl || !serviceRoleKey || !resendApiKey) {
      return NextResponse.json(
        { error: 'Missing required environment variables' },
        { status: 500 }
      )
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })

    const resend = new Resend(resendApiKey)

    const now = new Date()
    const nowIso = now.toISOString()
    const staleBefore = new Date(
      now.getTime() - 15 * 60 * 1000
    ).toISOString()

    let checked = 0
    let remindersSent = 0
    let followUpsResolved = 0
    let remindersFailed = 0

    // Only process follow-ups assigned to a business.
    const { data: followUps, error: fetchError } = await supabase
      .from('lead_follow_ups')
      .select('*')
      .eq('status', 'Pending')
      .not('business_id', 'is', null)
      .lte('due_at', nowIso)
      .is('reminder_sent_at', null)
      .or(
        `reminder_claimed_at.is.null,reminder_claimed_at.lt.${staleBefore}`
      )
      .limit(100)

    if (fetchError) {
      throw fetchError
    }

    for (const followUp of followUps || []) {
      checked++

      const businessId = followUp.business_id

      if (!businessId) {
        remindersFailed++
        continue
      }

      // Atomically claim this reminder within its business.
      const { data: claimed, error: claimError } = await supabase
        .from('lead_follow_ups')
        .update({
          reminder_claimed_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', followUp.id)
        .eq('business_id', businessId)
        .eq('status', 'Pending')
        .is('reminder_sent_at', null)
        .or(
          `reminder_claimed_at.is.null,reminder_claimed_at.lt.${staleBefore}`
        )
        .select('id')
        .maybeSingle()

      if (claimError) {
        console.error('Reminder claim failed:', claimError)
        remindersFailed++
        continue
      }

      if (!claimed) {
        continue
      }

      try {
        // Confirm the lead belongs to the same business.
        const { data: lead, error: leadError } = await supabase
          .from('leads')
          .select('*')
          .eq('id', followUp.lead_id)
          .eq('business_id', businessId)
          .maybeSingle()

        if (leadError) {
          throw leadError
        }

        if (!lead) {
          throw new Error(
            `Lead not found in business ${businessId}: ${followUp.lead_id}`
          )
        }

        if (lead.status === 'Converted' || lead.status === 'Lost') {
          const { error: resolveError } = await supabase
            .from('lead_follow_ups')
            .update({
              status: 'Resolved',
              resolved_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              reminder_claimed_at: null,
            })
            .eq('id', followUp.id)
            .eq('business_id', businessId)

          if (resolveError) {
            throw resolveError
          }

          followUpsResolved++
          continue
        }

        // Find the owner of this business.
        const { data: business, error: businessError } = await supabase
          .from('businesses')
          .select('id, name, created_by')
          .eq('id', businessId)
          .maybeSingle()

        if (businessError) {
          throw businessError
        }

        if (!business?.created_by) {
          throw new Error(
            `Business owner not found for business ${businessId}`
          )
        }

        const { data: ownerData, error: ownerError } =
          await supabase.auth.admin.getUserById(business.created_by)

        if (ownerError) {
          throw ownerError
        }

        const recipientEmail = ownerData.user?.email

        if (!recipientEmail) {
          throw new Error(
            `Business owner has no email address: ${business.created_by}`
          )
        }

        const enquiry =
          lead.enquiry ||
          'No enquiry details available'

        const businessName = business.name || 'Your business'

        const safeBusinessName = escapeHtml(businessName)
        const safeLeadName = escapeHtml(lead.name || 'Not provided')
        const safeLeadEmail = escapeHtml(lead.email || 'Not provided')
        const safeEnquiry = escapeHtml(enquiry)
        const safeStatus = escapeHtml(lead.status || 'New')

        // Send the reminder to this business owner only.
        const { error: emailError } = await resend.emails.send({
          from: 'NexaFlow AI <onboarding@resend.dev>',
          to: recipientEmail,
          subject: `${businessName}: Follow-up reminder for ${lead.name || 'new lead'}`,
          html: `
            <h2>Lead follow-up reminder</h2>
            <p>A lead in <strong>${safeBusinessName}</strong> is due for follow-up.</p>

            <h3>Lead details</h3>
            <p><strong>Name:</strong> ${safeLeadName}</p>
            <p><strong>Email:</strong> ${safeLeadEmail}</p>
            <p><strong>Enquiry:</strong> ${safeEnquiry}</p>
            <p><strong>Status:</strong> ${safeStatus}</p>

            <p>Please follow up with this lead.</p>
            <p>Sent by NexaFlow AI.</p>
          `,
        })

        if (emailError) {
          throw emailError
        }

        const sentAt = new Date().toISOString()

        const { data: updated, error: updateError } = await supabase
          .from('lead_follow_ups')
          .update({
            reminder_sent_at: sentAt,
            updated_at: sentAt,
          })
          .eq('id', followUp.id)
          .eq('business_id', businessId)
          .eq('status', 'Pending')
          .is('reminder_sent_at', null)
          .select('id')
          .maybeSingle()

        if (updateError) {
          throw updateError
        }

        if (!updated) {
          throw new Error('Reminder delivery could not be recorded.')
        }

        remindersSent++
      } catch (error) {
        console.error(
          `Reminder processing failed for ${followUp.id}:`,
          error
        )

        remindersFailed++

        // Release the claim so a later cron run can retry.
        const { error: releaseError } = await supabase
          .from('lead_follow_ups')
          .update({
            reminder_claimed_at: null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', followUp.id)
          .eq('business_id', businessId)
          .is('reminder_sent_at', null)

        if (releaseError) {
          console.error('Could not release reminder claim:', releaseError)
        }
      }
    }

    return NextResponse.json({
      success: true,
      checked,
      remindersSent,
      followUpsResolved,
      remindersFailed,
    })
  } catch (error) {
    unstable_rethrow(error)

    console.error('Follow-up cron error:', error)

    return NextResponse.json(
      {
        success: false,
        error: 'Failed to process follow-ups',
      },
      { status: 500 }
    )
  }
}