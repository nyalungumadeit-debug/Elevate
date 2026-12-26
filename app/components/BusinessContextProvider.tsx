'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { supabase } from '../supabase'

type Business = {
  id: string
  name: string
  currency: string
  role: string
}

type BusinessContextType = {
  businesses: Business[]
  selectedBusinessId: string
  setSelectedBusinessId: (id: string) => void
  loading: boolean
  error: string
  refreshBusinesses: () => Promise<void>
}

const BusinessContext = createContext<BusinessContextType | undefined>(
  undefined
)

export function BusinessProvider({ children }: { children: ReactNode }) {
  const [businesses, setBusinesses] = useState<Business[]>([])
  const [selectedBusinessId, setSelectedBusinessIdState] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const setSelectedBusinessId = useCallback((id: string) => {
    setSelectedBusinessIdState(id)

    if (typeof window !== 'undefined') {
      localStorage.setItem('nexaflow-business-id', id)
    }
  }, [])

  const refreshBusinesses = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession()

      if (sessionError) throw sessionError

      if (!session) {
        setBusinesses([])
        setSelectedBusinessIdState('')
        localStorage.removeItem('nexaflow-business-id')
        return
      }

      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser()

      if (authError) throw authError

      if (!user) {
        setBusinesses([])
        setSelectedBusinessIdState('')
        localStorage.removeItem('nexaflow-business-id')
        return
      }

      const { data: memberships, error: membershipError } = await supabase
        .from('business_members')
        .select('business_id, role')
        .eq('user_id', user.id)

      if (membershipError) throw membershipError

      const businessIds = (memberships || [])
        .map((membership) => membership.business_id)
        .filter(Boolean)

      if (businessIds.length === 0) {
        setBusinesses([])
        setSelectedBusinessIdState('')
        localStorage.removeItem('nexaflow-business-id')
        return
      }

      const { data: businessData, error: businessError } = await supabase
        .from('businesses')
        .select('id, name, currency')
        .in('id', businessIds)

      if (businessError) throw businessError

      const result: Business[] = (businessData || []).map((business) => ({
        id: business.id,
        name: business.name,
        currency: business.currency || 'USD',
        role:
          memberships?.find(
            (membership) => membership.business_id === business.id
          )?.role || 'staff',
      }))

      setBusinesses(result)

      const savedId =
        typeof window !== 'undefined'
          ? localStorage.getItem('nexaflow-business-id')
          : null

      const savedBusinessExists = result.some(
        (business) => business.id === savedId
      )

      if (savedBusinessExists && savedId) {
        setSelectedBusinessIdState(savedId)
      } else if (result.length > 0) {
        setSelectedBusinessId(result[0].id)
      } else {
        setSelectedBusinessIdState('')
      }
    } catch (err) {
      console.error('Business loading error:', err)
      setError(
        err instanceof Error ? err.message : 'Unable to load your businesses.'
      )
    } finally {
      setLoading(false)
    }
  }, [setSelectedBusinessId])

  useEffect(() => {
    void refreshBusinesses()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (
        event === 'SIGNED_IN' ||
        event === 'SIGNED_OUT' ||
        event === 'USER_UPDATED'
      ) {
        setTimeout(() => {
          void refreshBusinesses()
        }, 0)
      }
    })

    return () => subscription.unsubscribe()
  }, [refreshBusinesses])

  return (
    <BusinessContext.Provider
      value={{
        businesses,
        selectedBusinessId,
        setSelectedBusinessId,
        loading,
        error,
        refreshBusinesses,
      }}
    >
      {children}
    </BusinessContext.Provider>
  )
}

export function useBusiness() {
  const context = useContext(BusinessContext)

  if (!context) {
    throw new Error('useBusiness must be used inside BusinessProvider.')
  }

  return context
}