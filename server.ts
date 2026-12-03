import express, { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 3000;
const app = express();

app.use(express.json({ limit: '100kb' }));

export type AppointmentStatus = 'pending' | 'confirmed' | 'completed';

export interface AppointmentRecord {
  id: string;
  booking_reference: string;
  patient_name: string;
  mobile_number: string;
  treatment_id: string;
  treatment_title: string;
  preferred_date: string;
  preferred_time: string;
  notes: string;
  consent: boolean;
  status: AppointmentStatus;
  created_at: string;
  updated_at: string;
}

interface StaffConfigStore {
  salt?: string;
  passcodeHash?: string;
  claimedAt?: string;
}

const DATA_DIR = path.join(__dirname, 'data');
const APPOINTMENTS_FILE = path.join(DATA_DIR, 'appointments.json');
const STAFF_AUTH_FILE = path.join(DATA_DIR, 'staff_auth.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readLocalAppointments(): AppointmentRecord[] {
  ensureDataDir();
  if (!fs.existsSync(APPOINTMENTS_FILE)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(APPOINTMENTS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('[Athree Hospital] Error reading local appointments store:', err);
    return [];
  }
}

function writeLocalAppointments(records: AppointmentRecord[]): void {
  ensureDataDir();
  const tempFile = `${APPOINTMENTS_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(records, null, 2), 'utf-8');
  fs.renameSync(tempFile, APPOINTMENTS_FILE);
}

function readStaffAuthConfig(): StaffConfigStore {
  ensureDataDir();
  if (!fs.existsSync(STAFF_AUTH_FILE)) {
    return {};
  }
  try {
    return JSON.parse(fs.readFileSync(STAFF_AUTH_FILE, 'utf-8'));
  } catch {
    return {};
  }
}

function writeStaffAuthConfig(config: StaffConfigStore): void {
  ensureDataDir();
  const tempFile = `${STAFF_AUTH_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(config, null, 2), 'utf-8');
  fs.renameSync(tempFile, STAFF_AUTH_FILE);
}

// Supabase configuration helper (Server-Side Only)
function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (url && serviceKey && url.startsWith('https://')) {
    return { url, serviceKey };
  }
  return null;
}

// Persistent Storage Repository (Supabase PostgreSQL primary, Durable Local File fallback)
async function insertAppointmentRecord(record: AppointmentRecord): Promise<AppointmentRecord> {
  const supabase = getSupabaseConfig();
  if (supabase) {
    const response = await fetch(`${supabase.url}/rest/v1/appointments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabase.serviceKey,
        Authorization: `Bearer ${supabase.serviceKey}`,
        Prefer: 'return=representation'
      },
      body: JSON.stringify(record)
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => 'Unknown error');
      console.error('[Athree Hospital] Supabase insert error:', response.status, errBody);
      throw new Error('Failed to store appointment in Supabase PostgreSQL database.');
    }

    const rows = (await response.json()) as AppointmentRecord[];
    return rows[0] || record;
  }

  // Durable file persistence fallback when SUPABASE_URL is not yet configured
  const existing = readLocalAppointments();
  existing.unshift(record);
  writeLocalAppointments(existing);
  return record;
}

async function listAppointmentRecords(filters: {
  reference?: string;
  mobile?: string;
  status?: string;
}): Promise<AppointmentRecord[]> {
  const supabase = getSupabaseConfig();
  if (supabase) {
    const params = new URLSearchParams();
    params.set('select', '*');
    params.set('order', 'created_at.desc');

    if (filters.reference) {
      params.set('booking_reference', `ilike.*${filters.reference.trim()}*`);
    }
    if (filters.mobile) {
      params.set('mobile_number', `ilike.*${filters.mobile.replace(/\D/g, '')}*`);
    }
    if (filters.status && ['pending', 'confirmed', 'completed'].includes(filters.status)) {
      params.set('status', `eq.${filters.status}`);
    }

    const response = await fetch(`${supabase.url}/rest/v1/appointments?${params.toString()}`, {
      method: 'GET',
      headers: {
        apikey: supabase.serviceKey,
        Authorization: `Bearer ${supabase.serviceKey}`
      }
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => 'Unknown error');
      console.error('[Athree Hospital] Supabase query error:', response.status, errBody);
      throw new Error('Failed to retrieve appointments from Supabase PostgreSQL database.');
    }

    return (await response.json()) as AppointmentRecord[];
  }

  let records = readLocalAppointments();
  if (filters.reference) {
    const refQuery = filters.reference.trim().toLowerCase();
    records = records.filter((r) => r.booking_reference.toLowerCase().includes(refQuery));
  }
  if (filters.mobile) {
    const mobQuery = filters.mobile.replace(/\D/g, '');
    records = records.filter((r) => r.mobile_number.includes(mobQuery));
  }
  if (filters.status && ['pending', 'confirmed', 'completed'].includes(filters.status)) {
    records = records.filter((r) => r.status === filters.status);
  }
  return records;
}

async function findRecentDuplicateAppointment(params: {
  mobile_number: string;
  treatment_id: string;
  preferred_date: string;
  preferred_time: string;
}): Promise<AppointmentRecord | null> {
  const fiveMinutesAgo = Date.now() - 5 * 60 * 1000;
  const records = await listAppointmentRecords({ mobile: params.mobile_number });
  for (const r of records) {
    const createdTime = new Date(r.created_at).getTime();
    if (
      createdTime >= fiveMinutesAgo &&
      r.mobile_number === params.mobile_number &&
      r.treatment_id === params.treatment_id &&
      r.preferred_date === params.preferred_date &&
      r.preferred_time === params.preferred_time
    ) {
      return r;
    }
  }
  return null;
}

async function updateAppointmentStatusInDb(
  id: string,
  status: AppointmentStatus
): Promise<AppointmentRecord | null> {
  const nowIso = new Date().toISOString();
  const supabase = getSupabaseConfig();

  if (supabase) {
    const params = new URLSearchParams({ id: `eq.${id}` });
    const response = await fetch(`${supabase.url}/rest/v1/appointments?${params.toString()}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabase.serviceKey,
        Authorization: `Bearer ${supabase.serviceKey}`,
        Prefer: 'return=representation'
      },
      body: JSON.stringify({ status, updated_at: nowIso })
    });

    if (!response.ok) {
      throw new Error('Failed to update appointment status in Supabase.');
    }

    const rows = (await response.json()) as AppointmentRecord[];
    return rows[0] || null;
  }

  const records = readLocalAppointments();
  const idx = records.findIndex((r) => r.id === id || r.booking_reference === id);
  if (idx === -1) return null;

  records[idx] = {
    ...records[idx],
    status,
    updated_at: nowIso
  };
  writeLocalAppointments(records);
  return records[idx];
}

// Staff authentication & session management (In-memory signed tokens, scrypt password hashing)
const SESSION_SECRET = crypto.randomBytes(32);
const activeStaffTokens = new Map<string, number>(); // token -> expiresAt timestamp
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

function hashPasscode(passcode: string, salt: string): string {
  return crypto.scryptSync(passcode, salt, 64).toString('hex');
}

function isStaffAuthConfigured(): { configured: boolean; mode: 'env' | 'claimed' | 'unclaimed' } {
  const envPasscode = (process.env.STAFF_ADMIN_PASSCODE || '').trim();
  if (envPasscode.length > 0) {
    return { configured: true, mode: 'env' };
  }
  const claimed = readStaffAuthConfig();
  if (claimed.salt && claimed.passcodeHash) {
    return { configured: true, mode: 'claimed' };
  }
  return { configured: false, mode: 'unclaimed' };
}

function verifyStaffPasscode(passcode: string): boolean {
  const envPasscode = (process.env.STAFF_ADMIN_PASSCODE || '').trim();
  if (envPasscode.length > 0) {
    const a = Buffer.from(passcode);
    const b = Buffer.from(envPasscode);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  const claimed = readStaffAuthConfig();
  if (claimed.salt && claimed.passcodeHash) {
    const candidateHash = hashPasscode(passcode, claimed.salt);
    const a = Buffer.from(candidateHash, 'hex');
    const b = Buffer.from(claimed.passcodeHash, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  return false;
}

function issueStaffToken(): string {
  const nonce = crypto.randomBytes(24).toString('hex');
  const hmac = crypto.createHmac('sha256', SESSION_SECRET).update(nonce).digest('hex');
  const token = `${nonce}.${hmac}`;
  activeStaffTokens.set(token, Date.now() + SESSION_TTL_MS);
  return token;
}

function requireStaffAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Unauthorized: Staff authentication required.'
    });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  const expiresAt = activeStaffTokens.get(token);
  if (!expiresAt || Date.now() > expiresAt) {
    activeStaffTokens.delete(token);
    return res.status(401).json({
      success: false,
      message: 'Unauthorized: Session expired or invalid token.'
    });
  }

  next();
}

// Generate collision-resistant booking reference: ATH-YYYYMMDD-XXXX
function generateBookingReference(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = crypto.randomInt(1000, 9999);
  return `ATH-${y}${m}${d}-${rand}`;
}

// Validate Indian/10-digit mobile number
function normalizeAndValidateMobile(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (!/^[6-9]\d{9}$/.test(digits)) {
    return null;
  }
  return digits;
}

// API Route: Create Appointment Request (Public, Validated, Duplicate-Protected)
app.post('/api/appointments', async (req: Request, res: Response) => {
  try {
    const {
      patientName,
      mobileNumber,
      preferredDate,
      preferredTime,
      treatmentId,
      treatmentTitle,
      notes,
      consent
    } = req.body || {};

    const cleanName = typeof patientName === 'string' ? patientName.trim() : '';
    if (!cleanName || cleanName.length < 2 || cleanName.length > 120) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid patient full name (2 to 120 characters).'
      });
    }

    const cleanMobile = normalizeAndValidateMobile(mobileNumber);
    if (!cleanMobile) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid 10-digit Indian mobile number.'
      });
    }

    const cleanDate = typeof preferredDate === 'string' ? preferredDate.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      return res.status(400).json({
        success: false,
        message: 'Please select a valid preferred appointment date (YYYY-MM-DD).'
      });
    }

    if (consent !== true) {
      return res.status(400).json({
        success: false,
        message: 'Patient consent is required to submit an appointment request.'
      });
    }

    const cleanTreatmentId =
      typeof treatmentId === 'string' && treatmentId.trim()
        ? treatmentId.trim().slice(0, 80)
        : 'general-consultation';
    const cleanTreatmentTitle =
      typeof treatmentTitle === 'string' && treatmentTitle.trim()
        ? treatmentTitle.trim().slice(0, 120)
        : 'General Consultation';
    const cleanPreferredTime =
      typeof preferredTime === 'string' && preferredTime.trim()
        ? preferredTime.trim().slice(0, 80)
        : 'Morning (10:00 AM - 1:00 PM)';
    const cleanNotes =
      typeof notes === 'string' ? notes.trim().slice(0, 1000) : '';

    // Check for duplicate submission within the last 5 minutes
    const existingDuplicate = await findRecentDuplicateAppointment({
      mobile_number: cleanMobile,
      treatment_id: cleanTreatmentId,
      preferred_date: cleanDate,
      preferred_time: cleanPreferredTime
    });

    if (existingDuplicate) {
      return res.status(200).json({
        success: true,
        duplicate: true,
        message:
          'Your appointment request has already been recorded. Opening WhatsApp with your booking details.',
        appointment: {
          id: existingDuplicate.id,
          booking_reference: existingDuplicate.booking_reference,
          patient_name: existingDuplicate.patient_name,
          mobile_number: existingDuplicate.mobile_number,
          treatment_id: existingDuplicate.treatment_id,
          treatment_title: existingDuplicate.treatment_title,
          preferred_date: existingDuplicate.preferred_date,
          preferred_time: existingDuplicate.preferred_time,
          status: existingDuplicate.status,
          created_at: existingDuplicate.created_at
        }
      });
    }

    const nowIso = new Date().toISOString();
    const recordToSave: AppointmentRecord = {
      id: crypto.randomUUID(),
      booking_reference: generateBookingReference(),
      patient_name: cleanName,
      mobile_number: cleanMobile,
      treatment_id: cleanTreatmentId,
      treatment_title: cleanTreatmentTitle,
      preferred_date: cleanDate,
      preferred_time: cleanPreferredTime,
      notes: cleanNotes,
      consent: true,
      status: 'pending',
      created_at: nowIso,
      updated_at: nowIso
    };

    const saved = await insertAppointmentRecord(recordToSave);

    console.log(
      `[Athree Hospital] Persistent Appointment Stored: ${saved.booking_reference} (${saved.id}) for ${saved.treatment_title}`
    );

    return res.status(201).json({
      success: true,
      duplicate: false,
      message:
        'Your appointment request has been successfully submitted. WhatsApp is opening to send your booking details to Athree Hospital.',
      appointment: {
        id: saved.id,
        booking_reference: saved.booking_reference,
        patient_name: saved.patient_name,
        mobile_number: saved.mobile_number,
        treatment_id: saved.treatment_id,
        treatment_title: saved.treatment_title,
        preferred_date: saved.preferred_date,
        preferred_time: saved.preferred_time,
        status: saved.status,
        created_at: saved.created_at
      }
    });
  } catch (err) {
    console.error('[Athree Hospital] Error saving appointment:', err);
    return res.status(500).json({
      success: false,
      message:
        'We could not save your appointment request at this moment. Please try again or call our 24/7 helpline.'
    });
  }
});

// Staff Auth Status Route
app.get('/api/staff/auth-status', (_req: Request, res: Response) => {
  const status = isStaffAuthConfigured();
  const supabaseConfigured = Boolean(getSupabaseConfig());
  return res.json({
    success: true,
    configured: status.configured,
    mode: status.mode,
    storageEngine: supabaseConfigured ? 'supabase-postgresql' : 'persistent-local-json'
  });
});

// Staff First-Run Passcode Claim Route (Only active if STAFF_ADMIN_PASSCODE is not set and unclaimed)
app.post('/api/staff/claim', (req: Request, res: Response) => {
  const status = isStaffAuthConfigured();
  if (status.configured) {
    return res.status(403).json({
      success: false,
      message: 'Staff admin passcode is already configured.'
    });
  }

  const { passcode } = req.body || {};
  if (typeof passcode !== 'string' || passcode.trim().length < 6) {
    return res.status(400).json({
      success: false,
      message: 'Passcode must be at least 6 characters.'
    });
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const passcodeHash = hashPasscode(passcode.trim(), salt);
  writeStaffAuthConfig({
    salt,
    passcodeHash,
    claimedAt: new Date().toISOString()
  });

  const token = issueStaffToken();
  return res.status(201).json({
    success: true,
    token,
    message: 'Staff admin passcode initialized.'
  });
});

// Staff Login Route
app.post('/api/staff/login', (req: Request, res: Response) => {
  const { passcode } = req.body || {};
  if (typeof passcode !== 'string' || !passcode.trim()) {
    return res.status(400).json({
      success: false,
      message: 'Please enter the staff passcode.'
    });
  }

  if (!verifyStaffPasscode(passcode.trim())) {
    return res.status(401).json({
      success: false,
      message: 'Invalid staff passcode.'
    });
  }

  const token = issueStaffToken();
  return res.json({
    success: true,
    token
  });
});

// Staff Logout Route
app.post('/api/staff/logout', requireStaffAuth, (req: Request, res: Response) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.slice('Bearer '.length).trim();
  activeStaffTokens.delete(token);
  return res.json({ success: true });
});

// Protected Route: Fetch Appointments (Authorized Staff Only - No Unrestricted Public GET)
app.get('/api/appointments', requireStaffAuth, async (req: Request, res: Response) => {
  try {
    const reference = typeof req.query.reference === 'string' ? req.query.reference : undefined;
    const mobile = typeof req.query.mobile === 'string' ? req.query.mobile : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;

    const appointments = await listAppointmentRecords({ reference, mobile, status });
    return res.json({
      success: true,
      count: appointments.length,
      appointments
    });
  } catch (err) {
    console.error('[Athree Hospital] Error fetching appointments:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve appointments.'
    });
  }
});

// Protected Route: Update Appointment Status (Authorized Staff Only)
app.patch('/api/appointments/:id/status', requireStaffAuth, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { status } = req.body || {};

    if (!status || !['pending', 'confirmed', 'completed'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Status must be one of: pending, confirmed, completed.'
      });
    }

    const updated = await updateAppointmentStatusInDb(id, status as AppointmentStatus);
    if (!updated) {
      return res.status(404).json({
        success: false,
        message: 'Appointment record not found.'
      });
    }

    return res.json({
      success: true,
      appointment: updated
    });
  } catch (err) {
    console.error('[Athree Hospital] Error updating appointment status:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to update appointment status.'
    });
  }
});

// XML Sitemap Route
app.get('/sitemap.xml', (req, res) => {
  const appUrl = process.env.APP_URL || `http://localhost:${PORT}`;
  const slugList = [
    '',
    'about',
    'contact',
    'privacy',
    'treatments/hernia-repair',
    'treatments/gallstones',
    'treatments/appendicitis',
    'treatments/piles',
    'treatments/anal-fissure',
    'treatments/anal-fistula',
    'treatments/uterine-fibroids',
    'treatments/ovarian-cysts',
    'treatments/endometriosis',
    'treatments/hysterectomy',
    'treatments/lumbar-disc-prolapse',
    'treatments/cervical-disc-disease',
    'treatments/vertebral-compression-fractures'
  ];

  const urlElements = slugList
    .map(
      (slug) => `
    <url>
      <loc>${appUrl}/${slug}</loc>
      <lastmod>${new Date().toISOString().split('T')[0]}</lastmod>
      <changefreq>${slug === '' ? 'daily' : 'weekly'}</changefreq>
      <priority>${slug === '' ? '1.0' : slug.startsWith('treatments') ? '0.9' : '0.7'}</priority>
    </url>`
    )
    .join('');

  const xmlContent = `<?xml version="1.0" encoding="UTF-8"?>
  <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
    ${urlElements}
  </urlset>`;

  res.header('Content-Type', 'application/xml');
  res.send(xmlContent);
});

// Robots.txt Route
app.get('/robots.txt', (req, res) => {
  const appUrl = process.env.APP_URL || `http://localhost:${PORT}`;
  const robotsText = `User-agent: *
Allow: /
Disallow: /staff

Sitemap: ${appUrl}/sitemap.xml`;

  res.header('Content-Type', 'text/plain');
  res.send(robotsText);
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, () => {
    console.log(`[Athree Hospital] Server running on http://localhost:${PORT}`);
  });
}

startServer();
