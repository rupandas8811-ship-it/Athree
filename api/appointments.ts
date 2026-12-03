// Serverless API Endpoint for Vercel / Static Deployments (/api/appointments)
// Connects directly to Supabase PostgreSQL using server-side environment variables.
import crypto from 'crypto';

function generateBookingReference(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = crypto.randomInt(1000, 9999);
  return `ATH-${y}${m}${d}-${rand}`;
}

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

export default async function handler(req: any, res: any) {
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!supabaseUrl || !supabaseKey) {
    return res.status(503).json({
      success: false,
      message: 'Appointment database is not configured on this server. Please set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
    });
  }

  if (req.method === 'POST') {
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

      const nowIso = new Date().toISOString();
      const record = {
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

      const insertRes = await fetch(`${supabaseUrl}/rest/v1/appointments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
          Prefer: 'return=representation'
        },
        body: JSON.stringify(record)
      });

      if (!insertRes.ok) {
        return res.status(500).json({
          success: false,
          message: 'We could not save your appointment request at this moment.'
        });
      }

      const rows = await insertRes.json();
      const saved = rows[0] || record;

      return res.status(201).json({
        success: true,
        message:
          'Your appointment request has been successfully submitted. WhatsApp is opening to send your booking details to Athree Hospital.',
        appointment: saved
      });
    } catch {
      return res.status(500).json({
        success: false,
        message: 'We could not save your appointment request at this moment.'
      });
    }
  }

  return res.status(405).json({
    success: false,
    message: 'Method not allowed.'
  });
}
