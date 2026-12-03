// EstateFlow — Security Utilities
// Defense-in-depth: client-side security checks to complement server-side RLS

// ==================================================================
// Password strength validation
// ==================================================================
export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4  // 0=very weak, 4=very strong
  label: string
  color: string
  feedback: string[]
}

export function checkPasswordStrength(password: string): PasswordStrength {
  const feedback: string[] = []
  let numericScore = 0

  if (!password) return { score: 0, label: '', color: '#d1d5db', feedback: [] }

  // Length
  if (password.length >= 10) numericScore++
  else feedback.push('Use at least 10 characters')

  if (password.length >= 14) numericScore++

  // Character variety
  const hasLower = /[a-z]/.test(password)
  const hasUpper = /[A-Z]/.test(password)
  const hasNumber = /[0-9]/.test(password)
  const hasSpecial = /[^A-Za-z0-9]/.test(password)

  const variety = [hasLower, hasUpper, hasNumber, hasSpecial].filter(Boolean).length
  if (variety >= 3) numericScore++
  else {
    if (!hasUpper) feedback.push('Add an uppercase letter')
    if (!hasNumber) feedback.push('Add a number')
    if (!hasSpecial) feedback.push('Add a symbol (!@#$)')
  }

  // Bonus for length + variety
  if (password.length >= 14 && variety >= 4) numericScore = Math.min(numericScore + 1, 4)

  // Penalize common patterns
  const commonPatterns = [
    /^(123|password|qwerty|abc|letmein|welcome|admin)/i,
    /(.)\1{2,}/,  // repeated chars
    /(012|123|234|345|456|567|678|789|890)/,  // sequences
  ]
  for (const pattern of commonPatterns) {
    if (pattern.test(password)) {
      numericScore = Math.max(0, numericScore - 1)
      feedback.push('Avoid common patterns')
      break
    }
  }

  // Penalize dictionary words (very basic check)
  const weakWords = ['estate', 'house', 'home', 'manager', 'tenant', 'estateflow']
  if (weakWords.some(w => password.toLowerCase().includes(w))) {
    numericScore = Math.max(0, numericScore - 1)
    feedback.push('Avoid using estate-related words')
  }

  const score = Math.min(Math.max(numericScore, 0), 4) as 0 | 1 | 2 | 3 | 4

  const labels = ['Very Weak', 'Weak', 'Fair', 'Strong', 'Very Strong']
  const colors = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#10b981']

  return {
    score,
    label: labels[score],
    color: colors[score],
    feedback: feedback.slice(0, 3),
  }
}

// Minimum acceptable password score for EstateFlow
export const MIN_PASSWORD_SCORE = 2  // "Fair" or better

export function isPasswordStrongEnough(password: string): boolean {
  return checkPasswordStrength(password).score >= MIN_PASSWORD_SCORE
}

// ==================================================================
// Have I Been Pwned — check if password was in a data breach
// Uses k-Anonymity: only send first 5 chars of SHA-1 hash
// ==================================================================
export async function checkPasswordBreached(password: string): Promise<{ breached: boolean; count: number }> {
  try {
    // Hash with SHA-1
    const encoder = new TextEncoder()
    const data = encoder.encode(password)
    const hashBuffer = await crypto.subtle.digest('SHA-1', data)
    const hashArray = Array.from(new Uint8Array(hashBuffer))
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase()

    const prefix = hashHex.slice(0, 5)
    const suffix = hashHex.slice(5)

    // Query HIBP API (k-Anonymity — they never see our full hash)
    const response = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { 'Add-Padding': 'true' },
    })
    if (!response.ok) return { breached: false, count: 0 }

    const text = await response.text()
    const lines = text.split('\n')
    for (const line of lines) {
      const [hashSuffix, count] = line.trim().split(':')
      if (hashSuffix === suffix) {
        return { breached: true, count: parseInt(count, 10) }
      }
    }
    return { breached: false, count: 0 }
  } catch (e) {
    // If API fails, allow password but log
    console.log('HIBP check failed:', e)
    return { breached: false, count: 0 }
  }
}

// ==================================================================
// Email validation
// ==================================================================
export function isValidEmail(email: string): boolean {
  // RFC 5322-ish regex — good enough for practical use
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
  return re.test(email.trim())
}

// Disposable email domain check
const DISPOSABLE_DOMAINS = [
  'mailinator.com', 'guerrillamail.com', 'tempmail.com', 'throwaway.email',
  '10minutemail.com', 'yopmail.com', 'sharklasers.com', 'temp-mail.org',
  'fakeinbox.com', 'maildrop.cc', 'dispostable.com', 'trashmail.com',
]

export function isDisposableEmail(email: string): boolean {
  const domain = email.split('@')[1]?.toLowerCase() || ''
  return DISPOSABLE_DOMAINS.includes(domain)
}

// ==================================================================
// Input sanitization (defense-in-depth — RLS is primary defense)
// ==================================================================
export function sanitizeInput(input: string, maxLength: number = 500): string {
  if (!input) return ''
  return input
    .trim()
    .slice(0, maxLength)
    // Remove control characters
    .replace(/[\x00-\x1F\x7F]/g, '')
}

// Strict alphanumeric + limited punctuation (for names, house numbers, codes)
export function sanitizeIdentifier(input: string, maxLength: number = 100): string {
  if (!input) return ''
  return input
    .trim()
    .slice(0, maxLength)
    .replace(/[<>"'`;$()]/g, '')  // Remove injection-prone chars
    .replace(/[\x00-\x1F\x7F]/g, '')
}

// ==================================================================
// Rate limiting (client-side — server-side is primary)
// ==================================================================
const RATE_LIMIT_STORAGE_KEY = 'ef_rate_limits'

interface RateLimitEntry {
  count: number
  windowStart: number
}

export function checkRateLimit(action: string, maxAttempts: number, windowMs: number): { allowed: boolean; retryAfterMs: number } {
  try {
    const raw = localStorage.getItem(RATE_LIMIT_STORAGE_KEY)
    const limits: Record<string, RateLimitEntry> = raw ? JSON.parse(raw) : {}
    const now = Date.now()
    const entry = limits[action]

    if (!entry || now - entry.windowStart > windowMs) {
      limits[action] = { count: 1, windowStart: now }
      localStorage.setItem(RATE_LIMIT_STORAGE_KEY, JSON.stringify(limits))
      return { allowed: true, retryAfterMs: 0 }
    }

    if (entry.count >= maxAttempts) {
      const retryAfter = windowMs - (now - entry.windowStart)
      return { allowed: false, retryAfterMs: retryAfter }
    }

    entry.count++
    localStorage.setItem(RATE_LIMIT_STORAGE_KEY, JSON.stringify(limits))
    return { allowed: true, retryAfterMs: 0 }
  } catch {
    return { allowed: true, retryAfterMs: 0 }
  }
}

export function resetRateLimit(action: string) {
  try {
    const raw = localStorage.getItem(RATE_LIMIT_STORAGE_KEY)
    if (!raw) return
    const limits: Record<string, RateLimitEntry> = JSON.parse(raw)
    delete limits[action]
    localStorage.setItem(RATE_LIMIT_STORAGE_KEY, JSON.stringify(limits))
  } catch {}
}

// ==================================================================
// Secure session handling
// ==================================================================
export function clearAllSensitiveData() {
  try {
    localStorage.removeItem('ef_estate_data')
    localStorage.removeItem('ef_estate_id')
    localStorage.removeItem('ef_role')
    localStorage.removeItem(RATE_LIMIT_STORAGE_KEY)
    sessionStorage.clear()
  } catch {}
}

// ==================================================================
// CSRF-safe fetch wrapper (for future Edge Functions)
// ==================================================================
export async function secureFetch(url: string, options: RequestInit = {}): Promise<Response> {
  // Add security headers
  const headers = new Headers(options.headers || {})
  headers.set('X-Requested-With', 'XMLHttpRequest')
  // Same-origin by default (don't send cookies cross-origin)
  return fetch(url, {
    ...options,
    headers,
    credentials: 'same-origin',
  })
}
