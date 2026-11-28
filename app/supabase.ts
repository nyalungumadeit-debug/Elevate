import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()

if (!supabaseUrl || !supabaseKey) {
  throw new Error('Supabase environment variables are missing.')
}

console.log('Supabase URL being used:', supabaseUrl)

export const supabase = createClient(supabaseUrl, supabaseKey)