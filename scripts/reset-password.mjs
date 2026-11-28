import fs from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { createInterface } from 'node:readline/promises'

const envText = fs.readFileSync('.env.local', 'utf8')

for (const line of envText.split(/\r?\n/)) {
  const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)

  if (match && !process.env[match[1]]) {
    let value = match[2].trim()

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }

    process.env[match[1]] = value
  }
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const secretKey = process.env.SUPABASE_SECRET_KEY

if (!supabaseUrl || !secretKey) {
  throw new Error('Supabase URL or secret key is missing from .env.local')
}

const supabase = createClient(supabaseUrl, secretKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false
  }
})

const userId = 'e5049440-272a-475a-a744-0d358b153d10'

const rl = createInterface({
  input: process.stdin,
  output: process.stdout
})

try {
  const password = await rl.question('Enter your new password: ')

  if (password.length < 6) {
    throw new Error('Password must be at least 6 characters.')
  }

  const { error } = await supabase.auth.admin.updateUserById(
    userId,
    { password }
  )

  if (error) throw error

  console.log('Password successfully updated.')
} catch (error) {
  console.error('Password update failed:', error.message)
} finally {
  rl.close()
}
