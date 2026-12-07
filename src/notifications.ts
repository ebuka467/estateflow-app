// EstateFlow — Notification System
// Shows browser notifications with custom sounds when announcements arrive

// ==================================================================
// Types
// ==================================================================
export type NotificationSound = 'default' | 'chime' | 'bell' | 'alert' | 'bubble' | 'none'

interface SoundSpec {
  type: OscillatorType
  frequencies: number[]   // Frequency curve (Hz)
  duration: number        // Per stage (seconds)
  volume: number          // 0-1
}

// ==================================================================
// State
// ==================================================================
let audioCtx: AudioContext | null = null
let currentSound: NotificationSound = 'default'
let enabled = true
let volume = 0.6

// ==================================================================
// Sound definitions — synthesized via Web Audio API
// ==================================================================
const SOUND_SPECS: Record<Exclude<NotificationSound, 'none'>, SoundSpec[]> = {
  // iOS-style "Rebound" — rising three-note chime
  default: [
    { type: 'sine', frequencies: [660, 880], duration: 0.12, volume: 0.6 },
    { type: 'sine', frequencies: [880, 1100], duration: 0.12, volume: 0.6 },
    { type: 'sine', frequencies: [1100, 1320], duration: 0.18, volume: 0.5 },
  ],
  // Soft two-tone chime
  chime: [
    { type: 'sine', frequencies: [784, 784], duration: 0.25, volume: 0.5 },
    { type: 'sine', frequencies: [1047, 1047], duration: 0.35, volume: 0.45 },
  ],
  // Classic doorbell (ding-dong)
  bell: [
    { type: 'sine', frequencies: [740, 740], duration: 0.4, volume: 0.6 },
    { type: 'sine', frequencies: [554, 554], duration: 0.6, volume: 0.55 },
  ],
  // Attention-grabbing rising alert
  alert: [
    { type: 'triangle', frequencies: [440, 660], duration: 0.15, volume: 0.65 },
    { type: 'triangle', frequencies: [660, 880], duration: 0.15, volume: 0.65 },
    { type: 'triangle', frequencies: [880, 1100], duration: 0.2, volume: 0.6 },
  ],
  // Soft bubbly pop
  bubble: [
    { type: 'sine', frequencies: [500, 900], duration: 0.08, volume: 0.4 },
    { type: 'sine', frequencies: [600, 1000], duration: 0.08, volume: 0.4 },
    { type: 'sine', frequencies: [700, 1100], duration: 0.1, volume: 0.35 },
  ],
}

// ==================================================================
// Audio initialization (must happen after user gesture)
// ==================================================================
export function initAudio() {
  if (!audioCtx) {
    try {
      audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)()
    } catch (e) {
      console.log('Audio context unavailable:', e)
    }
  }
  if (audioCtx?.state === 'suspended') {
    audioCtx.resume().catch(() => {})
  }
}

// Resume audio on any user interaction (Chrome requires this)
if (typeof window !== 'undefined') {
  const resume = () => initAudio()
  window.addEventListener('click', resume, { once: true, passive: true })
  window.addEventListener('touchstart', resume, { once: true, passive: true })
}

// ==================================================================
// Sound playback
// ==================================================================
function playSoundStage(spec: SoundSpec, startTime: number) {
  if (!audioCtx) return
  const osc = audioCtx.createOscillator()
  const gain = audioCtx.createGain()

  osc.type = spec.type
  // Frequency ramp for "sweep" effects
  osc.frequency.setValueAtTime(spec.frequencies[0], startTime)
  if (spec.frequencies[1] !== spec.frequencies[0]) {
    osc.frequency.linearRampToValueAtTime(spec.frequencies[1], startTime + spec.duration)
  }

  // ADSR envelope
  gain.gain.setValueAtTime(0, startTime)
  gain.gain.linearRampToValueAtTime(spec.volume * volume, startTime + 0.01)
  gain.gain.linearRampToValueAtTime(spec.volume * volume * 0.8, startTime + spec.duration * 0.6)
  gain.gain.linearRampToValueAtTime(0, startTime + spec.duration)

  osc.connect(gain).connect(audioCtx.destination)
  osc.start(startTime)
  osc.stop(startTime + spec.duration + 0.05)
}

export function playNotificationSound(sound: NotificationSound = currentSound) {
  if (!enabled || sound === 'none') return
  initAudio()
  if (!audioCtx) return

  const stages = SOUND_SPECS[sound] || SOUND_SPECS.default
  let time = audioCtx.currentTime + 0.02
  for (const stage of stages) {
    playSoundStage(stage, time)
    time += stage.duration
  }
}

// Test a sound (used in settings preview)
export function previewSound(sound: NotificationSound) {
  const savedEnabled = enabled
  enabled = true
  playNotificationSound(sound)
  enabled = savedEnabled
}

// ==================================================================
// Browser notifications
// ==================================================================
export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window
}

export function getPermissionStatus(): NotificationPermission | 'unsupported' {
  if (!isNotificationSupported()) return 'unsupported'
  return Notification.permission
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (!isNotificationSupported()) return false
  if (Notification.permission === 'granted') return true
  if (Notification.permission === 'denied') return false
  try {
    const result = await Notification.requestPermission()
    return result === 'granted'
  } catch {
    return false
  }
}

export function showBrowserNotification(
  title: string,
  body: string,
  options: { icon?: string; tag?: string; sound?: NotificationSound; onClick?: () => void } = {}
) {
  if (!enabled) return
  const sound = options.sound ?? currentSound

  // Play sound via Web Audio (works reliably in foreground)
  playNotificationSound(sound)

  // Show browser notification if permitted
  if (isNotificationSupported() && Notification.permission === 'granted') {
    try {
      const n = new Notification(title, {
        body,
        icon: options.icon || '/favicon.ico',
        badge: '/favicon.ico',
        tag: options.tag || 'estateflow-' + Date.now(),
        requireInteraction: false,
        silent: true,  // We handle our own sound
      })
      if (options.onClick) {
        n.onclick = () => {
          window.focus()
          n.close()
          options.onClick?.()
        }
      }
      // Auto-close after 8s
      setTimeout(() => n.close(), 8000)
    } catch (e) {
      console.log('Notification failed:', e)
    }
  }
}

// ==================================================================
// Load / save user preferences
// ==================================================================
export function loadNotificationSettings() {
  try {
    const raw = localStorage.getItem('ef_notifications')
    if (raw) {
      const parsed = JSON.parse(raw)
      enabled = parsed.enabled !== false
      currentSound = parsed.sound || 'default'
      volume = typeof parsed.volume === 'number' ? parsed.volume : 0.6
    }
  } catch {}
}

export function saveNotificationSettings(settings: {
  enabled?: boolean
  sound?: NotificationSound
  volume?: number
}) {
  try {
    const current = { enabled, sound: currentSound, volume }
    const next = { ...current, ...settings }
    localStorage.setItem('ef_notifications', JSON.stringify(next))
    if (settings.enabled !== undefined) enabled = settings.enabled
    if (settings.sound !== undefined) currentSound = settings.sound
    if (settings.volume !== undefined) volume = settings.volume
  } catch {}
}

export function getNotificationSettings() {
  return {
    enabled,
    sound: currentSound,
    volume,
    permission: getPermissionStatus(),
    supported: isNotificationSupported(),
  }
}

// ==================================================================
// Sound metadata for settings UI
// ==================================================================
export const SOUND_OPTIONS: Array<{ id: NotificationSound; label: string; description: string; icon: string }> = [
  { id: 'default', label: 'Classic', description: 'iOS-style rising chime', icon: 'mdi:bell-ring' },
  { id: 'chime', label: 'Soft Chime', description: 'Gentle two-tone', icon: 'mdi:music-note' },
  { id: 'bell', label: 'Doorbell', description: 'Traditional ding-dong', icon: 'mdi:bell' },
  { id: 'alert', label: 'Alert', description: 'Attention-grabbing', icon: 'mdi:alert-circle' },
  { id: 'bubble', label: 'Bubble', description: 'Soft bubbly pop', icon: 'mdi:circle-opacity' },
  { id: 'none', label: 'Silent', description: 'Visual only', icon: 'mdi:bell-off' },
]

// ==================================================================
// Announcement-triggered notification
// ==================================================================
export function notifyAnnouncement(announcement: { title: string; message: string; priority?: string }, onOpen?: () => void) {
  const prefix = announcement.priority === 'urgent' ? '🚨 ' : announcement.priority === 'high' ? '📢 ' : '📣 '
  showBrowserNotification(
    prefix + announcement.title,
    announcement.message,
    {
      tag: 'announcement-' + announcement.title.slice(0, 20),
      onClick: onOpen,
    }
  )
}

export function notifyPayment(amount: string, estateName: string) {
  showBrowserNotification(
    '💰 Payment Received',
    `${amount} for ${estateName}`,
    { tag: 'payment' }
  )
}

export function notifyEmergency(type: string, house: string) {
  showBrowserNotification(
    '🚨 EMERGENCY: ' + type,
    `Reported at ${house}`,
    { tag: 'emergency-' + type, sound: 'alert' }
  )
}
