'use client'

import { useState } from 'react'
import { supabase } from '../supabase'
import { useBusiness } from '../components/BusinessContextProvider'

export default function AITestPage() {
  const {
    selectedBusinessId,
    loading: businessLoading,
  } = useBusiness()

  const [enquiry, setEnquiry] = useState(
    "Hi, I'm interested in getting a quote for installing solar panels. Can someone help me?"
  )
  const [reply, setReply] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function generateResponse() {
    setLoading(true)
    setReply('')
    setError('')

    try {
      if (businessLoading || !selectedBusinessId) {
        throw new Error('Please wait for a business to be selected.')
      }

      const { data, error: sessionError } =
        await supabase.auth.getSession()

      if (sessionError || !data.session) {
        throw new Error('Please sign in before testing NexaFlow AI.')
      }

      const response = await fetch('/api/ai-response', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${data.session.access_token}`,
          'x-business-id': selectedBusinessId,
        },
        body: JSON.stringify({ enquiry }),
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to generate a response.')
      }

      setReply(result.reply)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Something went wrong.'
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <main style={styles.page}>
      <div style={styles.container}>
        <h1 style={styles.heading}>NexaFlow AI Response Test</h1>

        <p style={styles.description}>
          Test how NexaFlow AI responds to a customer enquiry.
        </p>

        <label style={styles.label}>
          Sample Customer Enquiry
          <textarea
            value={enquiry}
            onChange={(event) => setEnquiry(event.target.value)}
            style={styles.textarea}
            placeholder="Enter a customer enquiry..."
          />
        </label>

        <button
          onClick={generateResponse}
          disabled={
            loading ||
            businessLoading ||
            !selectedBusinessId ||
            !enquiry.trim()
          }
          style={styles.button}
        >
          {loading ? 'Generating Response...' : 'Generate AI Response'}
        </button>

        {error && <div style={styles.error}>{error}</div>}

        {reply && (
          <section style={styles.replyCard}>
            <h2 style={styles.replyHeading}>NexaFlow AI Response</h2>
            <p style={styles.reply}>{reply}</p>
          </section>
        )}
      </div>
    </main>
  )
}

const styles = {
  page: {
    minHeight: '100vh',
    background: '#080d19',
    color: '#ffffff',
    padding: '50px 20px',
    fontFamily: 'Arial, sans-serif',
  },
  container: {
    maxWidth: '750px',
    margin: '0 auto',
  },
  heading: {
    fontSize: '30px',
    marginBottom: '10px',
  },
  description: {
    color: '#9aa9bf',
    marginBottom: '30px',
  },
  label: {
    display: 'flex',
    flexDirection: 'column' as const,
    gap: '10px',
    fontWeight: 600,
  },
  textarea: {
    width: '100%',
    minHeight: '150px',
    padding: '15px',
    boxSizing: 'border-box' as const,
    background: '#111a2b',
    color: '#ffffff',
    border: '1px solid #34445e',
    borderRadius: '8px',
    fontSize: '15px',
    resize: 'vertical' as const,
  },
  button: {
    marginTop: '20px',
    padding: '14px 22px',
    background: '#2878ed',
    color: '#ffffff',
    border: 'none',
    borderRadius: '7px',
    fontSize: '15px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  error: {
    marginTop: '20px',
    padding: '15px',
    background: '#351923',
    color: '#fca5a5',
    borderRadius: '8px',
  },
  replyCard: {
    marginTop: '30px',
    padding: '22px',
    background: '#111a2b',
    border: '1px solid #1d293d',
    borderRadius: '10px',
  },
  replyHeading: {
    fontSize: '19px',
    marginTop: 0,
    color: '#5c9aff',
  },
  reply: {
    color: '#e2e8f0',
    lineHeight: 1.7,
    whiteSpace: 'pre-wrap' as const,
  },
}