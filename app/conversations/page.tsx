'use client'

import Sidebar from '../components/Sidebar'
import { useEffect, useState, useCallback, useRef } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import { supabase } from '../supabase'
import { useBusiness } from '../components/BusinessContextProvider'
import { parsePhoneNumber } from 'libphonenumber-js'

type Message = {
  id: string
  conversation_id: string
  direction: 'incoming' | 'outgoing'
  message_text: string
  created_at: string
}

function formatCustomerPhone(phone: string) {
  try {
    const parsed = parsePhoneNumber(phone, 'ZA')

    if (!parsed) {
      return {
        formatted: phone,
        country: 'Unknown country',
        flag: '🌐',
      }
    }

    const countryCode = parsed.country
    const country = countryCode
      ? new Intl.DisplayNames(['en'], { type: 'region' }).of(countryCode) ?? countryCode
      : `+${parsed.countryCallingCode}`

    const flag = countryCode
      ? String.fromCodePoint(
          ...countryCode.split('').map(char => 127397 + char.charCodeAt(0))
        )
      : '🌐'

    return {
      formatted: parsed.formatInternational(),
      country,
      flag,
    }
  } catch {
    return {
      formatted: phone,
      country: 'Unknown country',
      flag: '🌐',
    }
  }
}

type Conversation = {
  id: string
  customer_phone: string
  created_at: string
  updated_at: string
  handling_mode: 'ai' | 'human'
  latestMessage: Message | null
  messageCount: number
}

type Pagination = {
  page: number
  pageSize: number
  totalCount: number
  totalPages: number
  hasPrevious: boolean
  hasNext: boolean
}

type ConsentSource = 'website_form' | 'written' | 'verbal'

const EMPTY_PAGINATION: Pagination = {
  page: 1,
  pageSize: 50,
  totalCount: 0,
  totalPages: 0,
  hasPrevious: false,
  hasNext: false,
}

function formatDate(date: string) {
  return new Intl.DateTimeFormat('en-ZA', {
    timeZone: 'Africa/Johannesburg',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(date))
}

export default function ConversationsPage() {
  const { selectedBusinessId, loading: businessLoading } = useBusiness()

  const activeBusinessId = useRef('')
  const conversationsBusinessId = useRef('')
  const pageRequestId = useRef(0)
  const messageRequestId = useRef(0)

  const sendRequestRef = useRef<{
    conversationId: string
    message: string
    id: string
  } | null>(null)

  const [conversations, setConversations] = useState<Conversation[]>([])
  const [messages, setMessages] = useState<Message[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [pagination, setPagination] = useState<Pagination>(EMPTY_PAGINATION)
  const [mobileView, setMobileView] = useState<'list' | 'chat'>('list')
  const [loading, setLoading] = useState(true)
  const [messageLoading, setMessageLoading] = useState(false)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [messageDraft, setMessageDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [resuming, setResuming] = useState(false)
  const [notice, setNotice] = useState('')

  // WhatsApp marketing consent state
  const [consentLoading, setConsentLoading] = useState(false)
  const [consentSaving, setConsentSaving] = useState(false)
  const [marketingOptIn, setMarketingOptIn] = useState(false)
  const [consentSource, setConsentSource] = useState<ConsentSource>('written')
  const [consentConfirmed, setConsentConfirmed] = useState(false)
  const [consentUpdatedAt, setConsentUpdatedAt] = useState<string | null>(null)

  const loadConversations = useCallback(async (
    businessId: string,
    requestedPage = 1
  ) => {
    const requestId = ++pageRequestId.current

    try {
      setError('')

      const { data, error: sessionError } =
        await supabase.auth.getSession()

      if (sessionError || !data.session) {
        throw new Error('Please sign in to view conversations.')
      }

      const response = await fetch(
        `/api/conversations?page=${requestedPage}`,
        {
          headers: {
            Authorization: `Bearer ${data.session.access_token}`,
            'x-business-id': businessId,
          },
          cache: 'no-store',
        }
      )

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to load conversations.')
      }

      if (
        activeBusinessId.current !== businessId ||
        pageRequestId.current !== requestId
      ) return

      conversationsBusinessId.current = businessId

      const loaded: Conversation[] = result.conversations ?? []

      setConversations(loaded)
      setPagination(result.pagination ?? EMPTY_PAGINATION)

      if (loaded.length > 0) {
        setSelectedId(current =>
          loaded.some(item => item.id === current)
            ? current
            : loaded[0].id
        )
      } else {
        setSelectedId('')
        messageRequestId.current += 1
        setMessages([])
        setMessageLoading(false)
      }
    } catch (err) {
      if (
        activeBusinessId.current !== businessId ||
        pageRequestId.current !== requestId
      ) return

      setError(
        err instanceof Error ? err.message : 'Unable to load conversations.'
      )
      conversationsBusinessId.current = ''
      messageRequestId.current += 1
      setConversations([])
      setSelectedId('')
      setMessages([])
      setMessageLoading(false)
    } finally {
      if (
        activeBusinessId.current === businessId &&
        pageRequestId.current === requestId
      ) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [])

  const loadMessages = useCallback(async (
    conversationId: string,
    businessId: string,
    showLoading = true
  ) => {
    if (!conversationId || !businessId) return

    const requestId = ++messageRequestId.current

    if (showLoading) {
      setMessageLoading(true)
    }

    try {
      const { data, error: sessionError } =
        await supabase.auth.getSession()

      if (sessionError || !data.session) {
        throw new Error('Please sign in again.')
      }

      const response = await fetch(
        `/api/conversations?conversationId=${encodeURIComponent(conversationId)}`,
        {
          headers: {
            Authorization: `Bearer ${data.session.access_token}`,
            'x-business-id': businessId,
          },
          cache: 'no-store',
        }
      )

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to load messages.')
      }

      if (
        activeBusinessId.current !== businessId ||
        messageRequestId.current !== requestId
      ) return

      setMessages(result.messages ?? [])
    } catch (err) {
      if (
        activeBusinessId.current !== businessId ||
        messageRequestId.current !== requestId
      ) return

      setError(
        err instanceof Error ? err.message : 'Unable to load messages.'
      )
      setMessages([])
    } finally {
      if (
        activeBusinessId.current === businessId &&
        messageRequestId.current === requestId
      ) {
        setMessageLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    activeBusinessId.current = selectedBusinessId || ''

    // Invalidate requests from the previous workspace.
    conversationsBusinessId.current = ''
    pageRequestId.current += 1
    messageRequestId.current += 1

    if (businessLoading) return

    if (!selectedBusinessId) {
      setConversations([])
      setMessages([])
      setSelectedId('')
      setPagination(EMPTY_PAGINATION)
      setLoading(false)
      setMessageLoading(false)
      setError('Select a business to view its conversations.')
      return
    }

    setConversations([])
    setMessages([])
    setSelectedId('')
    setPagination(EMPTY_PAGINATION)
    setLoading(true)
    setMessageLoading(false)
    setError('')
    setNotice('')
    setMessageDraft('')
    setMobileView('list')

    void loadConversations(selectedBusinessId, 1)
  }, [selectedBusinessId, businessLoading, loadConversations])

  // Load messages only when the selected conversation changes.
  // A conversation-list refresh alone must not trigger another message fetch.
  useEffect(() => {
    if (
      !selectedId ||
      !selectedBusinessId ||
      businessLoading ||
      conversationsBusinessId.current !== selectedBusinessId
    ) {
      messageRequestId.current += 1
      setMessages([])
      setMessageLoading(false)
      return
    }

    const conversationBelongsToBusiness = conversations.some(
      conversation => conversation.id === selectedId
    )

    if (!conversationBelongsToBusiness) {
      messageRequestId.current += 1
      setMessages([])
      setMessageLoading(false)
      return
    }

    void loadMessages(selectedId, selectedBusinessId)
  }, [
    selectedId,
    selectedBusinessId,
    businessLoading,
    loadMessages,
  ])

  // Load consent whenever the selected customer changes.
  useEffect(() => {
    let cancelled = false

    async function loadConsent() {
      if (!selectedId || !selectedBusinessId || businessLoading) {
        setMarketingOptIn(false)
        setConsentUpdatedAt(null)
        setConsentConfirmed(false)
        setConsentLoading(false)
        return
      }

      setConsentLoading(true)
      setMarketingOptIn(false)
      setConsentUpdatedAt(null)
      setConsentConfirmed(false)

      try {
        const { data, error: sessionError } =
          await supabase.auth.getSession()

        if (sessionError || !data.session) {
          throw new Error('Your session has expired. Please sign in again.')
        }

        const response = await fetch(
          `/api/whatsapp/consent?conversationId=${encodeURIComponent(selectedId)}`,
          {
            headers: {
              Authorization: `Bearer ${data.session.access_token}`,
              'x-business-id': selectedBusinessId,
            },
            cache: 'no-store',
          }
        )

        const result = await response.json()

        if (!response.ok) {
          throw new Error(result.error || 'Could not load consent status.')
        }

        if (!cancelled) {
          setMarketingOptIn(result.consent?.marketing_opt_in === true)
          setConsentUpdatedAt(
            result.consent?.marketing_opt_in_at ||
            result.consent?.updated_at ||
            null
          )
        }
      } catch (err) {
        if (!cancelled) {
          setNotice(
            err instanceof Error
              ? err.message
              : 'Could not load consent status.'
          )
        }
      } finally {
        if (!cancelled) setConsentLoading(false)
      }
    }

    void loadConsent()

    return () => {
      cancelled = true
    }
  }, [selectedId, selectedBusinessId, businessLoading])

  async function handleRefresh() {
    if (!selectedBusinessId) return

    const businessId = selectedBusinessId
    setRefreshing(true)

    await loadConversations(businessId, pagination.page)
  }

  async function handlePageChange(nextPage: number) {
    if (
      !selectedBusinessId ||
      loading ||
      nextPage < 1 ||
      nextPage > pagination.totalPages
    ) return

    setLoading(true)
    messageRequestId.current += 1
    setMessages([])
    setMessageLoading(false)

    await loadConversations(selectedBusinessId, nextPage)
  }

  async function handleSendMessage() {
    const message = messageDraft.trim()
    const businessId = selectedBusinessId

    if (!message || !selectedId || !businessId || sending) return

    const conversationId = selectedId

    // Reuse the same request ID when retrying an identical uncertain send.
    if (
      !sendRequestRef.current ||
      sendRequestRef.current.conversationId !== conversationId ||
      sendRequestRef.current.message !== message
    ) {
      sendRequestRef.current = {
        conversationId,
        message,
        id: crypto.randomUUID(),
      }
    }

    const clientRequestId = sendRequestRef.current.id
    let requestAttempted = false

    setSending(true)
    setError('')
    setNotice('')

    try {
      const { data, error: sessionError } =
        await supabase.auth.getSession()

      if (sessionError || !data.session) {
        throw new Error('Please sign in again.')
      }

      requestAttempted = true

      const response = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${data.session.access_token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({
          conversationId,
          message,
          clientRequestId,
        }),
      })

      const result = await response.json()

      if (!response.ok) {
        if (!result.outcomeUnknown && response.status !== 409) {
          sendRequestRef.current = null
        }

        throw new Error(result.error || 'Unable to send message.')
      }

      sendRequestRef.current = null

      if (
        activeBusinessId.current !== businessId ||
        selectedId !== conversationId
      ) return

      setMessageDraft('')

      // The manual reply pauses AI. Update the badge locally instead of
      // reloading the conversation list and causing another message fetch.
      setConversations(current =>
        current.map(conversation =>
          conversation.id === conversationId
            ? { ...conversation, handling_mode: 'human' }
            : conversation
        )
      )

      setNotice(
        result.alreadyProcessed
          ? 'This message was already processed. AI remains paused for this conversation.'
          : result.historySaved === false
            ? 'Message sent and AI paused, but the conversation history could not be saved. Please refresh.'
            : 'Message sent. AI is now paused for this conversation.'
      )

      // Refresh the message history without showing the loading state.
      // This is the only message fetch triggered by a successful send.
      await loadMessages(conversationId, businessId, false)
    } catch (err) {
      if (!requestAttempted) {
        sendRequestRef.current = null
      }

      if (activeBusinessId.current !== businessId) return

      setError(
        err instanceof Error ? err.message : 'Unable to send message.'
      )
    } finally {
      setSending(false)
    }
  }

  async function handleResumeAI() {
    const businessId = selectedBusinessId
    const conversationId = selectedId

    if (!businessId || !conversationId || resuming) return

    setResuming(true)
    setError('')
    setNotice('')

    try {
      const { data, error: sessionError } =
        await supabase.auth.getSession()

      if (sessionError || !data.session) {
        throw new Error('Please sign in again.')
      }

      const response = await fetch('/api/conversations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${data.session.access_token}`,
          'x-business-id': businessId,
        },
        body: JSON.stringify({
          conversationId,
          action: 'resume_ai',
        }),
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Unable to resume AI.')
      }

      if (activeBusinessId.current !== businessId) return

      await loadConversations(businessId, pagination.page)

      setNotice(
        'AI has been resumed. NexaFlow will handle future incoming messages automatically.'
      )
    } catch (err) {
      if (activeBusinessId.current !== businessId) return

      setError(
        err instanceof Error ? err.message : 'Unable to resume AI.'
      )
    } finally {
      setResuming(false)
    }
  }

  async function handleSaveConsent() {
    if (!selectedId || !selectedBusinessId || !consentConfirmed) {
      setNotice(
        'Confirm that the customer explicitly agreed before saving consent.'
      )
      return
    }

    setConsentSaving(true)
    setNotice('')
    setError('')

    try {
      const { data, error: sessionError } =
        await supabase.auth.getSession()

      if (sessionError || !data.session) {
        throw new Error('Your session has expired. Please sign in again.')
      }

      const response = await fetch('/api/whatsapp/consent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${data.session.access_token}`,
          'x-business-id': selectedBusinessId,
        },
        body: JSON.stringify({
          conversationId: selectedId,
          marketingOptIn: true,
          consentSource,
        }),
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Could not save consent.')
      }

      setMarketingOptIn(true)
      setConsentUpdatedAt(
        result.consent?.marketing_opt_in_at ||
        result.consent?.updated_at ||
        new Date().toISOString()
      )
      setConsentConfirmed(false)
      setNotice('Customer marketing consent saved.')
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not save consent.'
      )
    } finally {
      setConsentSaving(false)
    }
  }

  async function handleWithdrawConsent() {
    if (!selectedId || !selectedBusinessId) return

    setConsentSaving(true)
    setNotice('')
    setError('')

    try {
      const { data, error: sessionError } =
        await supabase.auth.getSession()

      if (sessionError || !data.session) {
        throw new Error('Your session has expired. Please sign in again.')
      }

      const response = await fetch('/api/whatsapp/consent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${data.session.access_token}`,
          'x-business-id': selectedBusinessId,
        },
        body: JSON.stringify({
          conversationId: selectedId,
          marketingOptIn: false,
          consentSource: 'other',
        }),
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Could not withdraw consent.')
      }

      setMarketingOptIn(false)
      setConsentUpdatedAt(null)
      setConsentConfirmed(false)
      setNotice('Marketing consent withdrawn.')
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not withdraw consent.'
      )
    } finally {
      setConsentSaving(false)
    }
  }

  function handleMessageKeyDown(
    event: KeyboardEvent<HTMLTextAreaElement>
  ) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void handleSendMessage()
    }
  }

  const selectedConversation = conversations.find(
    item => item.id === selectedId
  )

  const pageMessageCount = conversations.reduce(
    (total, item) => total + item.messageCount,
    0
  )

  const aiActiveCount = conversations.filter(
    item => item.handling_mode === 'ai'
  ).length

  const humanCount = conversations.filter(
    item => item.handling_mode === 'human'
  ).length

  const firstConversationNumber =
    pagination.totalCount === 0
      ? 0
      : (pagination.page - 1) * pagination.pageSize + 1

  const lastConversationNumber = Math.min(
    pagination.page * pagination.pageSize,
    pagination.totalCount
  )

  return (
    <main style={styles.page}>
      <Sidebar active="/conversations" />

      <section style={styles.content}>
        <header style={styles.header}>
          <div>
            <a href="/" style={styles.backLink}>
              ← Back to Dashboard
            </a>

            <h1 style={styles.heading}>WhatsApp Conversations</h1>

            <p style={styles.subtitle}>
              View customer conversations and manage AI or human replies.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing || loading || !selectedBusinessId}
            style={styles.refreshButton}
          >
            {refreshing ? 'Refreshing...' : '↻ Refresh'}
          </button>
        </header>

        <div style={styles.stats}>
          <div style={styles.statCard}>
            <p style={styles.statLabel}>Total Conversations</p>
            <h2 style={styles.statNumber}>
              {pagination.totalCount}
            </h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Messages (This Page)</p>
            <h2 style={styles.statNumber}>{pageMessageCount}</h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>AI Active (This Page)</p>
            <h2 style={styles.statNumber}>{aiActiveCount}</h2>
          </div>

          <div style={styles.statCard}>
            <p style={styles.statLabel}>Human (This Page)</p>
            <h2 style={styles.statNumber}>{humanCount}</h2>
          </div>
        </div>

        {error && <p style={styles.error}>{error}</p>}
        {notice && <p style={styles.notice}>{notice}</p>}

        <section
          className={
            mobileView === 'chat'
              ? 'chat-layout mobile-chat-open'
              : 'chat-layout'
          }
          style={styles.chatLayout}
        >
          <div className="conversation-panel" style={styles.conversationPanel}>
            <div style={styles.panelHeader}>
              <h2 style={styles.panelHeading}>Customers</h2>
              <span style={styles.countBadge}>
                {pagination.totalCount}
              </span>
            </div>

            {loading || businessLoading ? (
              <p style={styles.emptyText}>Loading conversations...</p>
            ) : conversations.length === 0 ? (
              <p style={styles.emptyText}>
                No WhatsApp conversations found yet.
              </p>
            ) : (
              conversations.map(conversation => (
                <button
                  type="button"
                  key={conversation.id}
                  onClick={() => {
                    setSelectedId(conversation.id)
                    setMobileView('chat')
                    setNotice('')
                    setError('')
                  }}
                  style={{
                    ...styles.conversationItem,
                    ...(selectedId === conversation.id
                      ? styles.selectedConversation
                      : {}),
                  }}
                >
                  <div style={styles.customerTop}>
                    <strong style={styles.customerPhone}>
                      {formatCustomerPhone(conversation.customer_phone).formatted}
                    </strong>
                    <span style={styles.messageCount}>
                      {conversation.messageCount} messages
                    </span>
                  </div>

                  <p style={styles.preview}>
                    {conversation.latestMessage
                      ? `${conversation.latestMessage.direction === 'incoming' ? 'Customer: ' : 'Outgoing: '}${conversation.latestMessage.message_text}`
                      : 'No messages yet.'}
                  </p>

                  <div style={styles.customerBottom}>
                    <span style={styles.date}>
                      {formatDate(conversation.updated_at)}
                    </span>

                    <span
                      style={
                        conversation.handling_mode === 'human'
                          ? styles.humanBadge
                          : styles.aiBadge
                      }
                    >
                      {conversation.handling_mode === 'human'
                        ? 'Human'
                        : 'AI Active'}
                    </span>
                  </div>
                </button>
              ))
            )}

            {!loading && pagination.totalCount > 0 && (
              <div style={styles.pagination}>
                <p style={styles.paginationInfo}>
                  Showing {firstConversationNumber}–{lastConversationNumber}
                  {' '}of {pagination.totalCount}
                </p>

                {pagination.totalPages > 1 && (
                  <div style={styles.paginationControls}>
                    <button
                      type="button"
                      onClick={() => void handlePageChange(pagination.page - 1)}
                      disabled={!pagination.hasPrevious || loading}
                      style={{
                        ...styles.pageButton,
                        opacity: !pagination.hasPrevious ? 0.4 : 1,
                      }}
                    >
                      ← Previous
                    </button>

                    <span style={styles.pageNumber}>
                      Page {pagination.page} of {pagination.totalPages}
                    </span>

                    <button
                      type="button"
                      onClick={() => void handlePageChange(pagination.page + 1)}
                      disabled={!pagination.hasNext || loading}
                      style={{
                        ...styles.pageButton,
                        opacity: !pagination.hasNext ? 0.4 : 1,
                      }}
                    >
                      Next →
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="message-panel" style={styles.messagePanel}>
            {selectedConversation ? (
              <>
                <div style={styles.chatHeader}>
                  <div style={styles.chatHeadingGroup}>
                    <button
                      type="button"
                      className="mobile-chat-back"
                      onClick={() => setMobileView('list')}
                    >
                      ← Conversations
                    </button>

                    <h2 style={styles.chatTitle}>
                      {formatCustomerPhone(selectedConversation.customer_phone).flag}{' '}
                      {formatCustomerPhone(selectedConversation.customer_phone).formatted}
                      {' · '}
                      {formatCustomerPhone(selectedConversation.customer_phone).country}
                    </h2>
                    <p style={styles.chatSubtitle}>
                      WhatsApp conversation
                    </p>
                  </div>

                  <div style={styles.statusControls}>
                    <span
                      style={
                        selectedConversation.handling_mode === 'human'
                          ? styles.humanBadge
                          : styles.aiBadge
                      }
                    >
                      {selectedConversation.handling_mode === 'human'
                        ? 'Human Handling'
                        : 'AI Active'}
                    </span>

                    {selectedConversation.handling_mode === 'human' && (
                      <button
                        type="button"
                        onClick={() => void handleResumeAI()}
                        disabled={resuming}
                        style={{
                          ...styles.resumeButton,
                          opacity: resuming ? 0.6 : 1,
                          cursor: resuming ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {resuming ? 'Resuming...' : 'Resume AI'}
                      </button>
                    )}
                  </div>
                </div>

                <div style={styles.messageArea}>
                  {messageLoading ? (
                    <p style={styles.emptyText}>Loading messages...</p>
                  ) : messages.length === 0 ? (
                    <p style={styles.emptyText}>
                      No messages in this conversation.
                    </p>
                  ) : (
                    messages.map(message => (
                      <div
                        key={message.id}
                        style={{
                          ...styles.messageRow,
                          justifyContent:
                            message.direction === 'outgoing'
                              ? 'flex-end'
                              : 'flex-start',
                        }}
                      >
                        <div
                          style={{
                            ...styles.messageBubble,
                            ...(message.direction === 'outgoing'
                              ? styles.outgoingBubble
                              : styles.incomingBubble),
                          }}
                        >
                          <span style={styles.sender}>
                            {message.direction === 'incoming'
                              ? 'CUSTOMER'
                              : 'NEXAFLOW'}
                          </span>

                          <p style={styles.messageText}>
                            {message.message_text}
                          </p>

                          <span style={styles.messageDate}>
                            {formatDate(message.created_at)}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* WhatsApp marketing consent controls */}
                <div style={styles.consentArea}>
                  <div style={styles.consentHeader}>
                    <div>
                      <h3 style={styles.consentTitle}>
                        WhatsApp Marketing Consent
                      </h3>

                      <p style={styles.consentDescription}>
                        {consentLoading
                          ? 'Checking customer consent...'
                          : marketingOptIn
                            ? 'Marketing consent is recorded for this customer.'
                            : 'No marketing consent is currently recorded.'}
                      </p>

                      {consentUpdatedAt && (
                        <p style={styles.consentTimestamp}>
                          Last recorded: {formatDate(consentUpdatedAt)}
                        </p>
                      )}
                    </div>

                    <span
                      style={
                        consentLoading
                          ? styles.consentPendingBadge
                          : marketingOptIn
                            ? styles.consentActiveBadge
                            : styles.consentInactiveBadge
                      }
                    >
                      {consentLoading
                        ? 'Checking'
                        : marketingOptIn
                          ? 'Opted In'
                          : 'Not Opted In'}
                    </span>
                  </div>

                  {!marketingOptIn && (
                    <>
                      <label style={styles.consentLabel}>
                        Consent source
                      </label>

                      <select
                        value={consentSource}
                        onChange={event =>
                          setConsentSource(event.target.value as ConsentSource)
                        }
                        disabled={consentSaving || consentLoading}
                        style={styles.consentSelect}
                      >
                        <option value="website_form">Website form</option>
                        <option value="written">Written consent</option>
                        <option value="verbal">Verbal consent</option>
                      </select>

                      <label style={styles.consentCheckboxLabel}>
                        <input
                          type="checkbox"
                          checked={consentConfirmed}
                          onChange={event =>
                            setConsentConfirmed(event.target.checked)
                          }
                          disabled={consentSaving || consentLoading}
                        />
                        <span>
                          I confirm that this customer explicitly agreed to
                          receive WhatsApp marketing messages.
                        </span>
                      </label>

                      <button
                        type="button"
                        onClick={() => void handleSaveConsent()}
                        disabled={
                          !consentConfirmed ||
                          consentSaving ||
                          consentLoading
                        }
                        style={{
                          ...styles.consentSaveButton,
                          opacity:
                            !consentConfirmed ||
                            consentSaving ||
                            consentLoading
                              ? 0.5
                              : 1,
                          cursor:
                            !consentConfirmed ||
                            consentSaving ||
                            consentLoading
                              ? 'not-allowed'
                              : 'pointer',
                        }}
                      >
                        {consentSaving
                          ? 'Saving...'
                          : 'Record Marketing Consent'}
                      </button>
                    </>
                  )}

                  {marketingOptIn && (
                    <button
                      type="button"
                      onClick={() => void handleWithdrawConsent()}
                      disabled={consentSaving || consentLoading}
                      style={{
                        ...styles.consentWithdrawButton,
                        opacity: consentSaving || consentLoading ? 0.5 : 1,
                      }}
                    >
                      {consentSaving
                        ? 'Updating...'
                        : 'Withdraw Marketing Consent'}
                    </button>
                  )}

                  <p style={styles.consentFootnote}>
                    Only record consent when the customer has genuinely
                    agreed to receive marketing messages.
                  </p>
                </div>

                <div style={styles.replyArea}>
                  <p style={styles.replyLabel}>MANUAL REPLY</p>

                  <div style={styles.replyControls}>
                    <textarea
                      value={messageDraft}
                      onChange={event => setMessageDraft(event.target.value)}
                      onKeyDown={handleMessageKeyDown}
                      placeholder="Type your WhatsApp message..."
                      disabled={sending}
                      rows={2}
                      style={styles.messageInput}
                    />

                    <button
                      type="button"
                      onClick={() => void handleSendMessage()}
                      disabled={!messageDraft.trim() || sending}
                      style={{
                        ...styles.sendButton,
                        opacity: !messageDraft.trim() || sending ? 0.5 : 1,
                        cursor:
                          !messageDraft.trim() || sending
                            ? 'not-allowed'
                            : 'pointer',
                      }}
                    >
                      {sending ? 'Sending...' : 'Send'}
                    </button>
                  </div>

                  <p style={styles.replyHint}>
                    Press Enter to send. Shift + Enter for a new line.
                  </p>
                </div>

                <div style={styles.chatFooter}>
                  {selectedConversation.handling_mode === 'human'
                    ? 'AI automatic replies are paused. You are handling this conversation manually. Select Resume AI when you are ready to hand it back.'
                    : 'AI automatic replies are active. Sending a manual reply will pause AI for this conversation.'}
                </div>
              </>
            ) : (
              <div style={styles.noSelection}>
                <h2 style={styles.chatTitle}>Your conversations</h2>
                <p style={styles.emptyText}>
                  {loading
                    ? 'Loading your conversations...'
                    : 'Select a customer on the left to view their messages.'}
                </p>
              </div>
            )}
          </div>
        </section>
      </section>

      <style jsx>{`
        .mobile-chat-back {
          display: none;
        }

        @media (max-width: 700px) {
          .chat-layout {
            display: block !important;
            min-height: 0 !important;
            width: 100%;
          }

          .conversation-panel {
            display: block;
            width: 100%;
            border-right: none !important;
          }

          .message-panel {
            display: none !important;
            width: 100%;
            min-height: 65vh;
          }

          .chat-layout.mobile-chat-open .conversation-panel {
            display: none !important;
          }

          .chat-layout.mobile-chat-open .message-panel {
            display: flex !important;
          }

          .mobile-chat-back {
            display: inline-flex;
            align-items: center;
            padding: 8px 12px;
            margin-bottom: 12px;
            background: #1d3760;
            color: #9dc5ff;
            border: 1px solid #304b70;
            border-radius: 7px;
            font-size: 13px;
            font-weight: 600;
            cursor: pointer;
          }

          .chat-layout.mobile-chat-open {
            min-height: 65vh !important;
          }
        }
      `}</style>
    </main>
  )
}

const styles: Record<string, CSSProperties> = {
  page: {
    minHeight: '100vh',
    display: 'flex',
    background: '#080d19',
    color: '#ffffff',
    fontFamily: 'Arial, sans-serif',
  },
  content: {
    flex: 1,
    minWidth: 0,
    padding: '35px',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '20px',
    marginBottom: '30px',
  },
  heading: {
    fontSize: '30px',
    margin: '12px 0 8px',
  },
  subtitle: {
    color: '#8d9bb1',
    margin: 0,
  },
  backLink: {
    color: '#5c9aff',
    textDecoration: 'none',
  },
  refreshButton: {
    padding: '12px 18px',
    background: '#2878ed',
    color: '#ffffff',
    border: 'none',
    borderRadius: '7px',
    fontSize: '14px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  stats: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '18px',
    marginBottom: '25px',
  },
  statCard: {
    background: '#111a2b',
    border: '1px solid #1d293d',
    padding: '20px 24px',
    borderRadius: '12px',
    minWidth: '190px',
  },
  statLabel: {
    color: '#9aa9bf',
    margin: '0 0 10px',
  },
  statNumber: {
    fontSize: '28px',
    margin: 0,
  },
  chatLayout: {
    display: 'grid',
    gridTemplateColumns: 'minmax(260px, 340px) minmax(0, 1fr)',
    minHeight: '560px',
    background: '#111a2b',
    border: '1px solid #1d293d',
    borderRadius: '12px',
    overflow: 'hidden',
  },
  conversationPanel: {
    borderRight: '1px solid #1d293d',
    minWidth: 0,
  },
  panelHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '22px',
    borderBottom: '1px solid #1d293d',
  },
  panelHeading: {
    margin: 0,
    fontSize: '18px',
  },
  countBadge: {
    background: '#1d3760',
    color: '#9dc5ff',
    padding: '4px 9px',
    borderRadius: '20px',
    fontSize: '12px',
  },
  conversationItem: {
    display: 'block',
    width: '100%',
    textAlign: 'left',
    padding: '18px',
    color: '#ffffff',
    background: 'transparent',
    border: 'none',
    borderBottom: '1px solid #1d293d',
    cursor: 'pointer',
  },
  selectedConversation: {
    background: '#192b46',
    borderLeft: '3px solid #3985ff',
  },
  customerTop: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: '8px',
  },
  customerPhone: {
    fontSize: '14px',
  },
  customerBottom: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '8px',
  },
  messageCount: {
    fontSize: '11px',
    color: '#8193ae',
  },
  preview: {
    color: '#aab6c9',
    fontSize: '13px',
    lineHeight: 1.5,
    margin: '10px 0',
    overflowWrap: 'anywhere',
  },
  date: {
    color: '#71819b',
    fontSize: '11px',
  },
  aiBadge: {
    display: 'inline-block',
    color: '#4ade80',
    background: '#123426',
    borderRadius: '20px',
    padding: '7px 11px',
    fontSize: '11px',
    fontWeight: 600,
    whiteSpace: 'nowrap',
  },
  humanBadge: {
    display: 'inline-block',
    color: '#fbbf24',
    background: '#493512',
    borderRadius: '20px',
    padding: '7px 11px',
    fontSize: '11px',
    fontWeight: 600,
    whiteSpace: 'nowrap',
  },
  pagination: {
    padding: '16px',
    borderTop: '1px solid #1d293d',
    background: '#0d1728',
  },
  paginationInfo: {
    color: '#9aa9bf',
    fontSize: '12px',
    textAlign: 'center',
    margin: '0 0 12px',
  },
  paginationControls: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: '8px',
  },
  pageButton: {
    padding: '9px 11px',
    background: '#1d3760',
    color: '#ffffff',
    border: '1px solid #304b70',
    borderRadius: '7px',
    fontSize: '12px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  pageNumber: {
    color: '#aab6c9',
    fontSize: '12px',
  },
  messagePanel: {
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
  },
  chatHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '12px',
    padding: '20px 24px',
    borderBottom: '1px solid #1d293d',
  },
  chatHeadingGroup: {
    minWidth: 0,
  },
  chatTitle: {
    fontSize: '18px',
    margin: '0 0 5px',
    overflowWrap: 'anywhere',
  },
  chatSubtitle: {
    color: '#8193ae',
    fontSize: '12px',
    margin: 0,
  },
  statusControls: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '10px',
  },
  resumeButton: {
    padding: '9px 14px',
    background: '#2878ed',
    color: '#ffffff',
    border: 'none',
    borderRadius: '7px',
    fontSize: '12px',
    fontWeight: 600,
  },
  messageArea: {
    flex: 1,
    padding: '24px',
    minHeight: '390px',
    maxHeight: '600px',
    overflowY: 'auto',
  },
  messageRow: {
    display: 'flex',
    marginBottom: '18px',
  },
  messageBubble: {
    maxWidth: '75%',
    padding: '13px 16px',
    borderRadius: '12px',
    overflowWrap: 'anywhere',
  },
  incomingBubble: {
    background: '#1a273b',
    border: '1px solid #2b3b53',
  },
  outgoingBubble: {
    background: '#173d70',
    border: '1px solid #285995',
  },
  sender: {
    color: '#9dc5ff',
    fontSize: '10px',
    fontWeight: 700,
    letterSpacing: '1px',
  },
  messageText: {
    color: '#ffffff',
    fontSize: '14px',
    lineHeight: 1.6,
    whiteSpace: 'pre-wrap',
    margin: '8px 0',
  },
  messageDate: {
    display: 'block',
    color: '#a5b5ca',
    fontSize: '10px',
    textAlign: 'right',
  },
  consentArea: {
    padding: '18px 20px',
    borderTop: '1px solid #1d293d',
    borderBottom: '1px solid #1d293d',
    background: '#101d30',
  },
  consentHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    gap: '12px',
    marginBottom: '14px',
  },
  consentTitle: {
    color: '#ffffff',
    fontSize: '14px',
    margin: '0 0 6px',
  },
  consentDescription: {
    color: '#aab6c9',
    fontSize: '12px',
    margin: 0,
    lineHeight: 1.5,
  },
  consentTimestamp: {
    color: '#71819b',
    fontSize: '11px',
    margin: '6px 0 0',
  },
  consentActiveBadge: {
    color: '#4ade80',
    background: '#123426',
    borderRadius: '20px',
    padding: '6px 10px',
    fontSize: '11px',
    fontWeight: 600,
    whiteSpace: 'nowrap',
  },
  consentInactiveBadge: {
    color: '#fbbf24',
    background: '#493512',
    borderRadius: '20px',
    padding: '6px 10px',
    fontSize: '11px',
    fontWeight: 600,
    whiteSpace: 'nowrap',
  },
  consentPendingBadge: {
    color: '#9dc5ff',
    background: '#1d3760',
    borderRadius: '20px',
    padding: '6px 10px',
    fontSize: '11px',
    fontWeight: 600,
    whiteSpace: 'nowrap',
  },
  consentLabel: {
    display: 'block',
    color: '#aab6c9',
    fontSize: '12px',
    marginBottom: '7px',
  },
  consentSelect: {
    display: 'block',
    width: '100%',
    maxWidth: '320px',
    padding: '10px',
    marginBottom: '12px',
    background: '#111a2b',
    color: '#ffffff',
    border: '1px solid #30415c',
    borderRadius: '7px',
    fontSize: '13px',
  },
  consentCheckboxLabel: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '9px',
    color: '#c4cede',
    fontSize: '12px',
    lineHeight: 1.5,
    marginBottom: '12px',
    cursor: 'pointer',
  },
  consentSaveButton: {
    padding: '10px 15px',
    background: '#2878ed',
    color: '#ffffff',
    border: 'none',
    borderRadius: '7px',
    fontSize: '12px',
    fontWeight: 600,
  },
  consentWithdrawButton: {
    padding: '10px 15px',
    background: 'transparent',
    color: '#f87171',
    border: '1px solid #713044',
    borderRadius: '7px',
    fontSize: '12px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  consentFootnote: {
    color: '#71819b',
    fontSize: '11px',
    lineHeight: 1.5,
    margin: '12px 0 0',
  },
  replyArea: {
    padding: '16px 20px',
    borderTop: '1px solid #1d293d',
    background: '#0d1728',
  },
  replyLabel: {
    color: '#9dc5ff',
    fontSize: '10px',
    fontWeight: 700,
    letterSpacing: '1.2px',
    margin: '0 0 10px',
  },
  replyControls: {
    display: 'flex',
    alignItems: 'stretch',
    gap: '10px',
  },
  messageInput: {
    flex: 1,
    minWidth: 0,
    resize: 'vertical',
    padding: '12px',
    background: '#111a2b',
    border: '1px solid #30415c',
    borderRadius: '8px',
    color: '#ffffff',
    fontSize: '14px',
    fontFamily: 'Arial, sans-serif',
    outline: 'none',
  },
  sendButton: {
    padding: '0 24px',
    background: '#2878ed',
    color: '#ffffff',
    border: 'none',
    borderRadius: '8px',
    fontSize: '14px',
    fontWeight: 600,
  },
  replyHint: {
    color: '#71819b',
    fontSize: '11px',
    margin: '8px 0 0',
  },
  chatFooter: {
    padding: '15px 20px',
    borderTop: '1px solid #1d293d',
    color: '#8193ae',
    fontSize: '12px',
    lineHeight: 1.6,
  },
  noSelection: {
    margin: 'auto',
    textAlign: 'center',
    padding: '30px',
  },
  emptyText: {
    color: '#9aa9bf',
    padding: '18px',
    fontSize: '14px',
  },
  error: {
    color: '#f87171',
    background: '#351a24',
    border: '1px solid #713044',
    borderRadius: '8px',
    padding: '12px 16px',
    marginBottom: '18px',
  },
  notice: {
    color: '#4ade80',
    background: '#123426',
    border: '1px solid #245b40',
    borderRadius: '8px',
    padding: '12px 16px',
    marginBottom: '18px',
  },
}