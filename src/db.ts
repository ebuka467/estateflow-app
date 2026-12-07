// EstateFlow — Supabase data service
// Makes the app fully live: all data is stored in Supabase and synced in real-time.

import { supabase } from './supabase'
import type { EstateConfig, Notification, Invoice, Complaint, EmergencyAlert, TenantInfo, GuestCode } from './types'

// ---------------------------------------------------------------
// Types
// ---------------------------------------------------------------
export type Role = 'manager' | 'tenant' | null

export interface SessionInfo {
  userId: string
  email: string
  role: Role
  estateId: string | null
}

// ---------------------------------------------------------------
// Auth helpers
// ---------------------------------------------------------------
export async function signUpManager(email: string, password: string, meta: { first_name: string; surname: string; phone: string }) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: meta },
  })
  if (error) throw error
  return data
}

export async function signInManager(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw error
  return data
}

export async function signOut() {
  await supabase.auth.signOut()
}

export async function currentUser() {
  const { data } = await supabase.auth.getUser()
  return data.user
}

// ---------------------------------------------------------------
// Estate creation + membership (runs on manager signup)
// ---------------------------------------------------------------
export async function createEstateForManager(userId: string, email: string, config: EstateConfig) {
  // Generate a unique 5-char join code
  const joinCode = Math.random().toString(36).slice(2, 7).toUpperCase()

  const { data: estate, error } = await supabase
    .from('estates')
    .insert([{
      name: config.estateName,
      manager_email: email,
      join_code: joinCode,
      monthly_dues: config.monthlyDues,
      app_dues: Math.round(config.monthlyDues * 0.10),
      subscription: 'free',
      color: config.color,
      primary_color: config.color,
      estate_account_number: config.estateAccountNumber,
      estate_account_name: config.estateAccountName,
      estate_bank: config.estateBank,
      font_family: config.fontFamily,
      theme_id: config.themeId,
      layout_id: config.layoutId,
      background_type: config.backgroundType,
      gradient_angle: config.gradientAngle,
      gradient_color1: config.gradientColors[0],
      gradient_color2: config.gradientColors[1],
      bg_image_url: config.bgImageUrl,
      enable_3d: config.enable3D,
      solid_bg_color: config.solidBgColor,
    }])
    .select()
    .single()

  if (error) throw error

  // Create manager membership
  await supabase.from('estate_memberships').insert([{
    user_id: userId,
    estate_id: estate.id,
    role: 'manager',
    status: 'active',
  }])

  // Create profile
  await supabase.from('profiles').upsert({
    id: userId,
    email,
    full_name: email,
    role: 'manager',
  })

  return estate
}

// ---------------------------------------------------------------
// Load estate by manager email
// ---------------------------------------------------------------
export async function loadEstateForManager(email: string) {
  const { data, error } = await supabase
    .from('estates')
    .select('*')
    .eq('manager_email', email)
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data
}

export async function loadEstateById(id: string) {
  const { data, error } = await supabase
    .from('estates')
    .select('*')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return data
}

export async function loadEstateByJoinCode(code: string) {
  const { data, error } = await supabase
    .from('estates')
    .select('*')
    .ilike('join_code', code.trim())
    .maybeSingle()
  if (error) throw error
  return data
}

// ---------------------------------------------------------------
// Save estate config back to DB
// ---------------------------------------------------------------
export async function saveEstateConfig(estateId: string, config: EstateConfig) {
  // Log config change (especially important for bank details)
  const { data: { user } } = await supabase.auth.getUser()
  if (user) {
    await supabase.rpc('log_security_event', {
      p_estate_id: estateId,
      p_action: 'estate_config_update',
      p_target_table: 'estates',
      p_target_id: estateId,
      p_metadata: {
        bank_changed: true,
        account_number: config.estateAccountNumber ? '***' + config.estateAccountNumber.slice(-4) : null,
        account_name: config.estateAccountName,
        bank: config.estateBank,
      },
    }).then(({ error }) => { if (error) console.log('Audit log note:', error.message) })
  }
  const { error } = await supabase
    .from('estates')
    .update({
      name: config.estateName,
      monthly_dues: config.monthlyDues,
      color: config.color,
      primary_color: config.color,
      estate_account_number: config.estateAccountNumber,
      estate_account_name: config.estateAccountName,
      estate_bank: config.estateBank,
      font_family: config.fontFamily,
      theme_id: config.themeId,
      layout_id: config.layoutId,
      background_type: config.backgroundType,
      gradient_angle: config.gradientAngle,
      gradient_color1: config.gradientColors[0],
      gradient_color2: config.gradientColors[1],
      bg_image_url: config.bgImageUrl,
      enable_3d: config.enable3D,
      solid_bg_color: config.solidBgColor,
      dark_mode: config.darkMode,
    })
    .eq('id', estateId)
  if (error) throw error
}

// ---------------------------------------------------------------
// DB row → App type mappers
// ---------------------------------------------------------------
export function estateRowToConfig(e: any): Partial<EstateConfig> {
  return {
    estateName: e.name,
    joinCode: e.join_code,
    monthlyDues: e.monthly_dues || 15000,
    estateAccountNumber: e.estate_account_number || '',
    estateAccountName: e.estate_account_name || '',
    estateBank: e.estate_bank || '',
    color: e.primary_color || e.color || '#1B873F',
    fontFamily: e.font_family || "'Plus Jakarta Sans', sans-serif",
    themeId: e.theme_id || 'modern-green',
    layoutId: e.layout_id || 'modern',
    backgroundType: e.background_type || 'solid',
    gradientAngle: e.gradient_angle || 135,
    gradientColors: [e.gradient_color1 || '#1B873F', e.gradient_color2 || '#065f46'] as [string, string],
    bgImageUrl: e.bg_image_url || '',
    enable3D: e.enable_3d !== false,
    solidBgColor: e.solid_bg_color || '',
    darkMode: e.dark_mode === true,
  }
}

export function announcementRowToApp(r: any): Notification {
  return {
    id: r.id,
    title: r.title,
    message: r.body,
    date: new Date(r.created_at || r.published_at || Date.now()).toLocaleString(),
    type: 'announcement',
    read: false,
    expiresAt: r.expires_at,
    durationHours: r.duration_hours,
  }
}

export function invoiceRowToApp(r: any): Invoice {
  return {
    id: r.id,
    tenantName: r.tenant_name,
    houseNumber: r.house_number,
    baseAmount: r.base_amount ?? r.amount ?? 0,
    serviceFee: r.service_fee ?? 0,
    processingFee: 0,
    totalAmount: r.total_amount ?? r.total ?? 0,
    estateSettlement: r.estate_settlement ?? r.base_amount ?? 0,
    estateflowShare: r.estateflow_share ?? r.service_fee ?? 0,
    date: r.date || new Date(r.created_at).toLocaleDateString(),
    status: (r.status || 'pending') as Invoice['status'],
    verifiedBy: r.verified_by,
    verifiedDate: r.verified_date,
    paymentReference: r.payment_reference,
    currency: r.currency || 'NGN',
  }
}

export function complaintRowToApp(r: any): Complaint {
  return {
    id: r.id,
    tenantName: r.tenant_name,
    houseNumber: r.house_number,
    category: r.category,
    description: r.description,
    date: r.date || new Date(r.created_at).toLocaleDateString(),
    status: (r.status || 'open') as Complaint['status'],
    priority: (r.priority || 'medium') as Complaint['priority'],
    assignedTo: r.assigned_to,
  }
}

export function alertRowToApp(r: any): EmergencyAlert {
  return {
    id: r.id,
    type: r.type,
    houseNumber: r.house_number,
    tenantName: r.tenant_name,
    date: new Date(r.created_at).toLocaleString(),
    location: r.location || '',
    status: (r.status || 'active') as EmergencyAlert['status'],
  }
}

export function tenantRowToApp(r: any): TenantInfo {
  return {
    name: r.name,
    houseNumber: r.house_number,
    avatar: r.avatar || '',
    email: r.email || '',
    joinedDate: r.joined_date || new Date(r.created_at).toLocaleDateString(),
    phone: r.phone || '',
  }
}

export function guestCodeRowToApp(r: any): GuestCode {
  return {
    code: r.code,
    type: r.guest_type,
    name: r.guest_name || '',
    house: r.house_number,
    date: new Date(r.created_at).toLocaleString(),
    vehicleInfo: r.vehicle_info,
    arrivalTime: r.arrival_time,
    expiresAt: r.expires_at,
  }
}

// ---------------------------------------------------------------
// Data loaders (one-time fetch)
// ---------------------------------------------------------------
export async function loadAnnouncements(estateId: string) {
  const { data, error } = await supabase
    .from('announcements')
    .select('*')
    .eq('estate_id', estateId)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) throw error
  return (data || []).map(announcementRowToApp)
}

export async function loadInvoices(estateId: string) {
  const { data, error } = await supabase
    .from('invoices')
    .select('*')
    .eq('estate_id', estateId)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw error
  return (data || []).map(invoiceRowToApp)
}

export async function loadInvoicesForTenant(estateId: string, houseNumber: string) {
  const { data, error } = await supabase
    .from('invoices')
    .select('*')
    .eq('estate_id', estateId)
    .ilike('house_number', houseNumber)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data || []).map(invoiceRowToApp)
}

export async function loadComplaints(estateId: string) {
  const { data, error } = await supabase
    .from('complaints')
    .select('*')
    .eq('estate_id', estateId)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw error
  return (data || []).map(complaintRowToApp)
}

export async function loadAlerts(estateId: string) {
  const { data, error } = await supabase
    .from('emergency_alerts')
    .select('*')
    .eq('estate_id', estateId)
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) throw error
  return (data || []).map(alertRowToApp)
}

export async function loadTenants(estateId: string) {
  const { data, error } = await supabase
    .from('tenants')
    .select('*')
    .eq('estate_id', estateId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data || []).map(tenantRowToApp)
}

export async function loadGuestCodes(estateId: string) {
  const { data, error } = await supabase
    .from('guest_codes')
    .select('*')
    .eq('estate_id', estateId)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) throw error
  return (data || []).map(guestCodeRowToApp)
}

// ---------------------------------------------------------------
// Writers
// ---------------------------------------------------------------
export async function createAnnouncement(estateId: string, userId: string | null, title: string, body: string, priority: string, durationHours: number | null) {
  // Ensure manager has membership (safety net for older estates)
  if (userId && estateId) await ensureManagerMembership(userId, estateId)

  const expiresAt = durationHours ? new Date(Date.now() + durationHours * 3600_000).toISOString() : null
  const { data, error } = await supabase
    .from('announcements')
    .insert([{
      estate_id: estateId,
      title,
      body,
      priority,
      author_id: userId,
      published_at: new Date().toISOString(),
      expires_at: expiresAt,
      duration_hours: durationHours,
    }])
    .select()
    .single()
  if (error) throw error
  return announcementRowToApp(data)
}

// Safety net: ensure user has manager membership on an estate.
// Fixes older estates that were created before memberships were required.
async function ensureManagerMembership(userId: string, estateId: string) {
  try {
    const { data } = await supabase
      .from('estate_memberships')
      .select('id')
      .eq('user_id', userId)
      .eq('estate_id', estateId)
      .eq('role', 'manager')
      .limit(1)
    if (!data || data.length === 0) {
      await supabase.from('estate_memberships').insert([{
        user_id: userId,
        estate_id: estateId,
        role: 'manager',
        status: 'active',
      }])
    }
  } catch (e) {
    console.log('Membership ensure note:', e)
  }
}

export async function createInvoice(estateId: string, inv: Partial<Invoice>) {
  const { data, error } = await supabase
    .from('invoices')
    .insert([{
      estate_id: estateId,
      tenant_name: inv.tenantName || '',
      house_number: inv.houseNumber || '',
      amount: inv.baseAmount || 0,
      base_amount: inv.baseAmount || 0,
      service_fee: inv.serviceFee || 0,
      total: inv.totalAmount || 0,
      total_amount: inv.totalAmount || 0,
      estate_settlement: inv.estateSettlement || 0,
      estateflow_share: inv.estateflowShare || 0,
      status: inv.status || 'pending',
      currency: inv.currency || 'NGN',
      date: inv.date || new Date().toLocaleDateString(),
      payment_reference: inv.paymentReference,
    }])
    .select()
    .single()
  if (error) throw error
  return invoiceRowToApp(data)
}

export async function updateInvoiceStatus(invoiceId: string, status: Invoice['status'], verifiedBy?: string) {
  // Load invoice to get estate + user
  const { data: inv } = await supabase.from('invoices').select('estate_id, total_amount, tenant_name, house_number').eq('id', invoiceId).single()
  const { data: { user } } = await supabase.auth.getUser()
  if (inv && user) {
    await ensureManagerMembership(user.id, inv.estate_id)
    // Log sensitive financial operation to audit trail
    await supabase.rpc('log_security_event', {
      p_estate_id: inv.estate_id,
      p_action: `invoice_${status}`,
      p_target_table: 'invoices',
      p_target_id: invoiceId,
      p_metadata: {
        status,
        verified_by: verifiedBy,
        amount: inv.total_amount,
        tenant: inv.tenant_name,
        house: inv.house_number,
      },
    }).then(({ error }) => { if (error) console.log('Audit log note:', error.message) })
  }
  const { error } = await supabase
    .from('invoices')
    .update({
      status,
      verified_by: verifiedBy,
      verified_date: verifiedBy ? new Date().toISOString() : null,
    })
    .eq('id', invoiceId)
  if (error) throw error
}

export async function createComplaint(estateId: string, userId: string | null, c: { tenantName: string; houseNumber: string; category: string; description: string }) {
  const { data, error } = await supabase
    .from('complaints')
    .insert([{
      estate_id: estateId,
      tenant_id: userId,
      tenant_name: c.tenantName,
      house_number: c.houseNumber,
      category: c.category,
      description: c.description,
      status: 'open',
      priority: 'medium',
      date: new Date().toLocaleDateString(),
    }])
    .select()
    .single()
  if (error) throw error
  return complaintRowToApp(data)
}

export async function updateComplaintStatus(id: string, status: Complaint['status']) {
  const { error } = await supabase
    .from('complaints')
    .update({ status })
    .eq('id', id)
  if (error) throw error
}

export async function createEmergencyAlert(estateId: string, userId: string | null, a: { type: string; houseNumber: string; tenantName: string; location: string }) {
  // Tenant creates — verify tenant membership exists
  if (userId && estateId) {
    try {
      const { data: existing } = await supabase
        .from('estate_memberships')
        .select('id')
        .eq('user_id', userId)
        .eq('estate_id', estateId)
        .limit(1)
      if (!existing || existing.length === 0) {
        // Auto-create tenant membership
        await supabase.from('estate_memberships').insert([{
          user_id: userId, estate_id: estateId, role: 'tenant', status: 'active',
        }])
      }
    } catch (e) { console.log('Alert membership note:', e) }
  }
  const { data, error } = await supabase
    .from('emergency_alerts')
    .insert([{
      estate_id: estateId,
      reporter_id: userId,
      type: a.type,
      house_number: a.houseNumber,
      tenant_name: a.tenantName,
      location: a.location,
      status: 'active',
    }])
    .select()
    .single()
  if (error) throw error
  return alertRowToApp(data)
}

export async function updateAlertStatus(id: string, status: EmergencyAlert['status']) {
  const { error } = await supabase
    .from('emergency_alerts')
    .update({
      status,
      responded_at: status === 'responded' ? new Date().toISOString() : null,
      resolved_at: status === 'resolved' ? new Date().toISOString() : null,
    })
    .eq('id', id)
  if (error) throw error
}

export async function createGuestCode(estateId: string, tenantId: string | null, g: { code: string; guest_type: string; guest_name: string; house_number: string; vehicle_info?: string }) {
  const expiresAt = new Date(Date.now() + 2 * 3600_000).toISOString() // 2h
  const { data, error } = await supabase
    .from('guest_codes')
    .insert([{
      estate_id: estateId,
      tenant_id: tenantId,
      code: g.code,
      guest_type: g.guest_type,
      guest_name: g.guest_name,
      house_number: g.house_number,
      vehicle_info: g.vehicle_info,
      status: 'active',
      expires_at: expiresAt,
    }])
    .select()
    .single()
  if (error) throw error
  return guestCodeRowToApp(data)
}

// ---------------------------------------------------------------
// Tenant join flow
// ---------------------------------------------------------------
export async function tenantJoinEstate(estateId: string, userId: string | null, info: { name: string; houseNumber: string; email: string; phone: string }) {
  // Insert tenant record
  const { data: tenant, error: tenantError } = await supabase
    .from('tenants')
    .insert([{
      estate_id: estateId,
      user_id: userId,
      name: info.name,
      house_number: info.houseNumber,
      email: info.email,
      phone: info.phone,
      joined_date: new Date().toLocaleDateString(),
      status: 'active',
    }])
    .select()
    .single()
  if (tenantError) throw tenantError

  // Create estate membership for the tenant
  if (userId) {
    await supabase.from('estate_memberships').insert([{
      user_id: userId,
      estate_id: estateId,
      role: 'tenant',
      status: 'active',
    }]).then(({ error }) => { if (error) console.error('Membership insert failed:', error) })

    // Upsert profile
    await supabase.from('profiles').upsert({
      id: userId,
      email: info.email,
      full_name: info.name,
      role: 'tenant',
    }).then(({ error }) => { if (error) console.error('Profile upsert failed:', error) })
  }

  return tenant
}

// ---------------------------------------------------------------
// Determine role + estate for a logged-in user
// ---------------------------------------------------------------
export async function loadUserRole(userId: string): Promise<SessionInfo | null> {
  // Look up memberships
  const { data, error } = await supabase
    .from('estate_memberships')
    .select('estate_id, role, status')
    .eq('user_id', userId)
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(1)
  if (error) {
    console.error('Membership lookup failed:', error)
    return null
  }
  if (!data || data.length === 0) return null
  const m = data[0]
  const { data: user } = await supabase.auth.getUser()
  return {
    userId,
    email: user.user?.email || '',
    role: m.role as Role,
    estateId: m.estate_id,
  }
}

// ---------------------------------------------------------------
// Real-time subscriptions
// ---------------------------------------------------------------
export function subscribeToAnnouncements(estateId: string, onUpdate: (rows: Notification[]) => void) {
  // Initial load
  loadAnnouncements(estateId).then(onUpdate).catch(e => console.error('Announcements load failed:', e))

  const channel = supabase
    .channel('announcements:' + estateId)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements', filter: `estate_id=eq.${estateId}` }, () => {
      loadAnnouncements(estateId).then(onUpdate).catch(e => console.error(e))
    })
    .subscribe()

  return () => { supabase.removeChannel(channel) }
}

export function subscribeToInvoices(estateId: string, onUpdate: (rows: Invoice[]) => void) {
  loadInvoices(estateId).then(onUpdate).catch(e => console.error('Invoices load failed:', e))
  const channel = supabase
    .channel('invoices:' + estateId)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices', filter: `estate_id=eq.${estateId}` }, () => {
      loadInvoices(estateId).then(onUpdate).catch(e => console.error(e))
    })
    .subscribe()
  return () => { supabase.removeChannel(channel) }
}

export function subscribeToComplaints(estateId: string, onUpdate: (rows: Complaint[]) => void) {
  loadComplaints(estateId).then(onUpdate).catch(e => console.error('Complaints load failed:', e))
  const channel = supabase
    .channel('complaints:' + estateId)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'complaints', filter: `estate_id=eq.${estateId}` }, () => {
      loadComplaints(estateId).then(onUpdate).catch(e => console.error(e))
    })
    .subscribe()
  return () => { supabase.removeChannel(channel) }
}

export function subscribeToAlerts(estateId: string, onUpdate: (rows: EmergencyAlert[]) => void) {
  loadAlerts(estateId).then(onUpdate).catch(e => console.error('Alerts load failed:', e))
  const channel = supabase
    .channel('alerts:' + estateId)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'emergency_alerts', filter: `estate_id=eq.${estateId}` }, () => {
      loadAlerts(estateId).then(onUpdate).catch(e => console.error(e))
    })
    .subscribe()
  return () => { supabase.removeChannel(channel) }
}

export function subscribeToTenants(estateId: string, onUpdate: (rows: TenantInfo[]) => void) {
  loadTenants(estateId).then(onUpdate).catch(e => console.error('Tenants load failed:', e))
  const channel = supabase
    .channel('tenants:' + estateId)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tenants', filter: `estate_id=eq.${estateId}` }, () => {
      loadTenants(estateId).then(onUpdate).catch(e => console.error(e))
    })
    .subscribe()
  return () => { supabase.removeChannel(channel) }
}

export function subscribeToGuestCodes(estateId: string, onUpdate: (rows: GuestCode[]) => void) {
  loadGuestCodes(estateId).then(onUpdate).catch(e => console.error('Guest codes load failed:', e))
  const channel = supabase
    .channel('guests:' + estateId)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'guest_codes', filter: `estate_id=eq.${estateId}` }, () => {
      loadGuestCodes(estateId).then(onUpdate).catch(e => console.error(e))
    })
    .subscribe()
  return () => { supabase.removeChannel(channel) }
}
