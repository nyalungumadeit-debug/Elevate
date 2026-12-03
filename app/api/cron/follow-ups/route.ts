import { connection } from 'next/server'
import { NextResponse } from 'next/server';
import { unstable_rethrow } from 'next/navigation';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';

export async function GET(request: Request) {
  try {
    await connection()
    const authHeader = request.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;

    if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const resendApiKey = process.env.RESEND_API_KEY;
    const recipientEmail = process.env.RESEND_TEST_EMAIL;

    if (!supabaseUrl || !serviceRoleKey || !resendApiKey || !recipientEmail) {
      return NextResponse.json(
        { error: 'Missing required environment variables' },
        { status: 500 }
      );
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const resend = new Resend(resendApiKey);

    const now = new Date();
    const nowIso = now.toISOString();
    const staleBefore = new Date(
      now.getTime() - 15 * 60 * 1000
    ).toISOString();

    let checked = 0;
    let remindersSent = 0;
    let followUpsResolved = 0;
    let remindersFailed = 0;

    const { data: followUps, error: fetchError } = await supabase
      .from('lead_follow_ups')
      .select('*')
      .eq('status', 'Pending')
      .lte('due_at', nowIso)
      .is('reminder_sent_at', null)
      .or(
        `reminder_claimed_at.is.null,reminder_claimed_at.lt.${staleBefore}`
      )
      .limit(100);

    if (fetchError) {
      throw fetchError;
    }

    for (const followUp of followUps || []) {
      checked++;

      // Atomically claim the reminder.
      const { data: claimed, error: claimError } = await supabase
        .from('lead_follow_ups')
        .update({
          reminder_claimed_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', followUp.id)
        .eq('status', 'Pending')
        .is('reminder_sent_at', null)
        .or(
          `reminder_claimed_at.is.null,reminder_claimed_at.lt.${staleBefore}`
        )
        .select('id')
        .maybeSingle();

      if (claimError) {
        console.error('Reminder claim failed:', claimError);
        remindersFailed++;
        continue;
      }

      if (!claimed) {
        continue;
      }

      try {
        const { data: lead, error: leadError } = await supabase
          .from('leads')
          .select('*')
          .eq('id', followUp.lead_id)
          .eq('user_id', followUp.user_id)
          .maybeSingle();

        if (leadError) {
          throw leadError;
        }

        if (!lead) {
          throw new Error(`Lead not found: ${followUp.lead_id}`);
        }

        if (lead.status === 'Converted' || lead.status === 'Lost') {
          const { error: resolveError } = await supabase
            .from('lead_follow_ups')
            .update({
              status: 'Resolved',
              resolved_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq('id', followUp.id);

          if (resolveError) {
            throw resolveError;
          }

          followUpsResolved++;
          continue;
        }

        const enquiry =
          lead.enquiry ||
          lead.message ||
          lead.notes ||
          'No enquiry details available';

        const { error: emailError } = await resend.emails.send({
          from: 'NexaFlow AI <onboarding@resend.dev>',
          to: recipientEmail,
          subject: `Follow-up reminder: ${lead.name}`,
          html: `
            <h2>Lead follow-up reminder</h2>
            <p>A lead has been waiting for follow-up for 24 hours.</p>

            <h3>Lead details</h3>
            <p><strong>Name:</strong> ${lead.name || 'Not provided'}</p>
            <p><strong>Email:</strong> ${lead.email || 'Not provided'}</p>
            <p><strong>Enquiry:</strong> ${enquiry}</p>
            <p><strong>Status:</strong> ${lead.status || 'New'}</p>

            <p>Please follow up with this lead.</p>
            <p>Sent by NexaFlow AI.</p>
          `,
        });

        if (emailError) {
          throw emailError;
        }

        const { data: updated, error: updateError } = await supabase
          .from('lead_follow_ups')
          .update({
            reminder_sent_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', followUp.id)
          .eq('status', 'Pending')
          .is('reminder_sent_at', null)
          .select('id')
          .maybeSingle();

        if (updateError) {
          throw updateError;
        }

        if (!updated) {
          throw new Error('Reminder delivery could not be recorded.');
        }

        remindersSent++;
      } catch (error) {
        console.error(
          `Reminder processing failed for ${followUp.id}:`,
          error
        );

        remindersFailed++;

        const { error: releaseError } = await supabase
          .from('lead_follow_ups')
          .update({
            reminder_claimed_at: null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', followUp.id)
          .is('reminder_sent_at', null);

        if (releaseError) {
          console.error('Could not release reminder claim:', releaseError);
        }
      }
    }

    return NextResponse.json({
      success: true,
      checked,
      remindersSent,
      followUpsResolved,
      remindersFailed,
    });
  } catch (error) {
    // Allow Next.js internal rendering signals to pass through.
    unstable_rethrow(error);

    console.error('Follow-up cron error:', error);

    return NextResponse.json(
      {
        success: false,
        error: 'Failed to process follow-ups',
      },
      { status: 500 }
    );
  }
}