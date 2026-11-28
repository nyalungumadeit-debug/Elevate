'use client'

import { useState } from 'react'
import { supabase } from '../supabase'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isSignUp, setIsSignUp] = useState(false)
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (loading) return

    setLoading(true)
    setMessage('Connecting...')

    try {
      if (isSignUp) {
        const { error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        })

        if (error) throw error

        setMessage('Account created. You can now sign in.')
        setIsSignUp(false)
        setPassword('')
        return
      }

      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })

      if (error) throw error

      setMessage('Login successful. Opening NexaFlow dashboard...')

      window.location.replace('/')

    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Login failed.'
      )
      setLoading(false)
    }
  }

  return (
    <main style={{
      minHeight: '100vh',
      background: '#080d19',
      color: 'white',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
      fontFamily: 'Arial, sans-serif'
    }}>
      <form onSubmit={handleSubmit} style={{
        width: '100%',
        maxWidth: 420,
        background: '#111a2b',
        padding: 36,
        borderRadius: 16
      }}>
        <h1>NexaFlow AI</h1>

        <p>{isSignUp ? 'Create your customer account' : 'Sign in to your account'}</p>

        <label>Email address</label>
        <input
          type="email"
          required
          value={email}
          onChange={e => setEmail(e.target.value)}
          style={fieldStyle}
        />

        <label>Password</label>
        <input
          type="password"
          required
          minLength={6}
          value={password}
          onChange={e => setPassword(e.target.value)}
          style={fieldStyle}
        />

        <button type="submit" disabled={loading} style={{
          ...buttonStyle,
          opacity: loading ? 0.6 : 1
        }}>
          {loading ? 'Please wait...' : isSignUp ? 'Create account' : 'Sign in'}
        </button>

        {message && <p style={{ marginTop: 16 }}>{message}</p>}

        <p style={{ marginTop: 24 }}>
          {isSignUp ? 'Already have an account?' : 'New to NexaFlow AI?'}{' '}
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setIsSignUp(!isSignUp)
              setMessage('')
            }}
            style={{
              color: '#65a5ff',
              background: 'none',
              border: 'none',
              cursor: 'pointer'
            }}
          >
            {isSignUp ? 'Sign in' : 'Create account'}
          </button>
        </p>
      </form>
    </main>
  )
}

const fieldStyle = {
  display: 'block',
  width: '100%',
  boxSizing: 'border-box' as const,
  padding: 12,
  margin: '8px 0 20px',
  borderRadius: 8,
  background: '#080d19',
  color: 'white',
  border: '1px solid #34445f',
}

const buttonStyle = {
  width: '100%',
  padding: 14,
  borderRadius: 8,
  border: 'none',
  background: '#2878ed',
  color: 'white',
  cursor: 'pointer',
  fontWeight: 'bold' as const,
}