import React, { useState } from 'react';
import { TREATMENT_CATEGORIES, TREATMENTS, ATHREE_HOSPITAL_CONFIG } from '../data/hospitalData';
import { AppointmentRequest } from '../types/hospital';
import { Calendar, Clock, User, Phone, MessageSquare, CheckCircle, AlertCircle, ArrowRight } from 'lucide-react';

interface AppointmentFormProps {
  initialTreatmentId?: string;
  onSuccess?: () => void;
  className?: string;
  compact?: boolean;
}

interface SubmittedAppointmentInfo {
  bookingReference: string;
  patientName: string;
  mobileNumber: string;
  treatmentTitle: string;
  preferredDate: string;
  preferredTime: string;
  whatsappOpened: boolean;
}

export function buildWhatsAppBookingMessage(info: {
  bookingReference: string;
  patientName: string;
  mobileNumber: string;
  treatmentTitle: string;
  preferredDate: string;
  preferredTime: string;
}): string {
  return [
    'Hello Athree Hospital,',
    '',
    'I would like to confirm my appointment request.',
    '',
    `Booking Reference: ${info.bookingReference}`,
    `Patient Name: ${info.patientName}`,
    `Mobile Number: ${info.mobileNumber}`,
    `Treatment: ${info.treatmentTitle}`,
    `Preferred Date: ${info.preferredDate}`,
    `Preferred Time: ${info.preferredTime}`,
    '',
    'Please contact me to confirm the appointment.',
    '',
    'Thank you.'
  ].join('\n');
}

export function buildWhatsAppBookingUrl(info: {
  bookingReference: string;
  patientName: string;
  mobileNumber: string;
  treatmentTitle: string;
  preferredDate: string;
  preferredTime: string;
}): string {
  const message = buildWhatsAppBookingMessage(info);
  return `https://wa.me/${ATHREE_HOSPITAL_CONFIG.whatsapp}?text=${encodeURIComponent(message)}`;
}

export const AppointmentForm: React.FC<AppointmentFormProps> = ({
  initialTreatmentId = '',
  onSuccess,
  className = '',
  compact = false
}) => {
  const tomorrowStr = new Date(Date.now() + 86400000).toISOString().split('T')[0];

  const [formData, setFormData] = useState<AppointmentRequest>({
    patientName: '',
    mobileNumber: '',
    preferredDate: tomorrowStr,
    preferredTime: 'Morning (10:00 AM - 1:00 PM)',
    treatmentId: initialTreatmentId || 'hernia-repair',
    treatmentTitle: TREATMENTS[initialTreatmentId]?.title || 'Hernia Repair',
    notes: '',
    consent: true
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedData, setSubmittedData] = useState<SubmittedAppointmentInfo | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const handleTreatmentChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const value = e.target.value;
    const selectedTreatment = TREATMENTS[value];
    setFormData((prev) => ({
      ...prev,
      treatmentId: value,
      treatmentTitle: selectedTreatment ? selectedTreatment.title : 'General Consultation'
    }));
  };

  const validate = () => {
    const errs: Record<string, string> = {};
    if (!formData.patientName.trim()) {
      errs.patientName = 'Please enter patient full name';
    } else if (formData.patientName.trim().length < 2) {
      errs.patientName = 'Name must be at least 2 characters';
    }

    let cleanPhone = formData.mobileNumber.replace(/\D/g, '');
    if (cleanPhone.length === 12 && cleanPhone.startsWith('91')) {
      cleanPhone = cleanPhone.slice(2);
    } else if (cleanPhone.length === 11 && cleanPhone.startsWith('0')) {
      cleanPhone = cleanPhone.slice(1);
    }

    if (!cleanPhone) {
      errs.mobileNumber = 'Please enter mobile number';
    } else if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      errs.mobileNumber = 'Please enter a valid 10-digit Indian mobile number';
    }

    if (!formData.preferredDate) {
      errs.preferredDate = 'Please select preferred date';
    }

    if (!formData.consent) {
      errs.consent = 'You must consent to be contacted regarding this appointment';
    }

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const triggerWhatsAppRedirect = (url: string): boolean => {
    try {
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return true;
    } catch {
      return false;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!validate()) return;

    setIsSubmitting(true);

    try {
      const response = await fetch('/api/appointments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(formData)
      });

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error('Appointment server did not return a valid confirmation response.');
      }

      const data = await response.json();

      if (!response.ok || !data.success || !data.appointment?.booking_reference) {
        throw new Error(
          data?.message ||
            'We could not save your appointment request at this moment. Please try again or call our helpline.'
        );
      }

      const saved = data.appointment;
      const bookingInfo = {
        bookingReference: saved.booking_reference,
        patientName: saved.patient_name || formData.patientName.trim(),
        mobileNumber: saved.mobile_number || formData.mobileNumber.trim(),
        treatmentTitle: saved.treatment_title || formData.treatmentTitle,
        preferredDate: saved.preferred_date || formData.preferredDate,
        preferredTime: saved.preferred_time || formData.preferredTime || 'Morning (10:00 AM - 1:00 PM)'
      };

      const whatsappUrl = buildWhatsAppBookingUrl(bookingInfo);

      // Automatically open WhatsApp only after confirmed server/database save
      const opened = triggerWhatsAppRedirect(whatsappUrl);

      setSubmittedData({
        ...bookingInfo,
        whatsappOpened: opened
      });

      if (onSuccess) onSuccess();
    } catch (err: any) {
      setSubmitError(
        err?.message ||
          'Unable to save your appointment request right now. Please try again or call our 24/7 helpline at ' +
            ATHREE_HOSPITAL_CONFIG.phone
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (submittedData) {
    const whatsappUrl = buildWhatsAppBookingUrl(submittedData);

    return (
      <div className={`bg-white rounded-2xl p-6 sm:p-8 border border-emerald-100 shadow-xl text-center ${className}`}>
        <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-4">
          <CheckCircle className="w-10 h-10" />
        </div>
        <span className="inline-block px-3 py-1 bg-amber-50 text-amber-800 border border-amber-200 font-semibold text-xs rounded-full mb-2">
          Appointment Request Pending Confirmation
        </span>
        <h3 className="text-2xl font-bold text-slate-900 mb-2">Thank You, {submittedData.patientName}!</h3>

        {submittedData.whatsappOpened ? (
          <p className="text-slate-700 text-sm max-w-md mx-auto mb-3 font-medium">
            Your appointment request has been successfully submitted. WhatsApp is opening to send your booking details to Athree Hospital.
          </p>
        ) : null}

        <p className="text-slate-600 text-xs sm:text-sm max-w-md mx-auto mb-6">
          Your appointment request is saved. Please click below to send your appointment details through WhatsApp if it did not open automatically.
        </p>

        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-6 text-left max-w-md mx-auto text-xs space-y-2">
          <div className="flex justify-between">
            <span className="text-slate-500">Booking Reference:</span>
            <span className="font-mono font-bold text-blue-900">{submittedData.bookingReference}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Treatment:</span>
            <span className="font-semibold text-slate-800">{submittedData.treatmentTitle}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Preferred Slot:</span>
            <span className="font-medium text-slate-800">
              {submittedData.preferredDate} · {submittedData.preferredTime}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Hospital Contact:</span>
            <span className="font-medium text-slate-800">{ATHREE_HOSPITAL_CONFIG.phone}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Request Status:</span>
            <span className="text-amber-700 font-semibold">Pending Hospital Confirmation</span>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full sm:w-auto px-5 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm rounded-xl transition-colors inline-flex items-center justify-center gap-2 shadow-sm"
          >
            <MessageSquare className="w-4 h-4" />
            Send Appointment Details via WhatsApp
          </a>
          <button
            type="button"
            onClick={() => {
              setSubmittedData(null);
              setFormData({
                patientName: '',
                mobileNumber: '',
                preferredDate: tomorrowStr,
                preferredTime: 'Morning (10:00 AM - 1:00 PM)',
                treatmentId: initialTreatmentId || 'hernia-repair',
                treatmentTitle: TREATMENTS[initialTreatmentId]?.title || 'Hernia Repair',
                notes: '',
                consent: true
              });
            }}
            className="w-full sm:w-auto px-5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-sm rounded-xl transition-colors"
          >
            Book Another Request
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className={`bg-white rounded-2xl p-6 sm:p-8 border border-slate-200 shadow-xl ${className}`}>
      <div className="mb-6">
        <h3 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Book a Consultation</h3>
        <p className="text-slate-500 text-xs sm:text-sm mt-1">
          Select your specialty, date, and contact details. Our patient coordinator will contact you promptly.
        </p>
      </div>

      {submitError && (
        <div className="mb-4 p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{submitError}</span>
        </div>
      )}

      <div className="space-y-4">
        {/* Patient Name */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Patient Full Name <span className="text-rose-500">*</span>
          </label>
          <div className="relative">
            <User className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="text"
              placeholder="e.g. Ramesh Kumar"
              value={formData.patientName}
              onChange={(e) => setFormData({ ...formData, patientName: e.target.value })}
              className={`w-full pl-9 pr-4 py-2.5 text-sm bg-slate-50 border ${errors.patientName ? 'border-rose-400 bg-rose-50/20' : 'border-slate-200'} rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 transition-all text-slate-900`}
            />
          </div>
          {errors.patientName && <p className="text-rose-500 text-xs mt-1">{errors.patientName}</p>}
        </div>

        {/* Mobile Number */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Mobile Number <span className="text-rose-500">*</span>
          </label>
          <div className="relative">
            <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="tel"
              placeholder="10-digit mobile number"
              value={formData.mobileNumber}
              onChange={(e) => setFormData({ ...formData, mobileNumber: e.target.value })}
              className={`w-full pl-9 pr-4 py-2.5 text-sm bg-slate-50 border ${errors.mobileNumber ? 'border-rose-400 bg-rose-50/20' : 'border-slate-200'} rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 transition-all text-slate-900`}
            />
          </div>
          {errors.mobileNumber && <p className="text-rose-500 text-xs mt-1">{errors.mobileNumber}</p>}
        </div>

        {/* Treatment / Specialty Dropdown */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Treatment / Specialty <span className="text-rose-500">*</span>
          </label>
          <select
            value={formData.treatmentId}
            onChange={handleTreatmentChange}
            className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 transition-all font-medium text-slate-800"
          >
            {TREATMENT_CATEGORIES.map((cat) => (
              <optgroup key={cat.id} label={cat.name}>
                {cat.treatments.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>

        {/* Date & Time Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Preferred Date <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="date"
                min={new Date().toISOString().split('T')[0]}
                value={formData.preferredDate}
                onChange={(e) => setFormData({ ...formData, preferredDate: e.target.value })}
                className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 transition-all text-slate-900"
              />
            </div>
            {errors.preferredDate && <p className="text-rose-500 text-xs mt-1">{errors.preferredDate}</p>}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Time Slot</label>
            <div className="relative">
              <Clock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <select
                value={formData.preferredTime}
                onChange={(e) => setFormData({ ...formData, preferredTime: e.target.value })}
                className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 transition-all text-slate-900"
              >
                <option value="Morning (10:00 AM - 1:00 PM)">Morning (10:00 AM - 1:00 PM)</option>
                <option value="Afternoon (2:00 PM - 5:00 PM)">Afternoon (2:00 PM - 5:00 PM)</option>
                <option value="Evening (5:00 PM - 8:00 PM)">Evening (5:00 PM - 8:00 PM)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Optional Notes */}
        {!compact && (
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Describe Your Symptoms or Medical Notes (Optional)
            </label>
            <textarea
              rows={2}
              placeholder="Provide any context or symptoms (e.g. pain duration, previous reports)..."
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 transition-all text-slate-900"
            />
          </div>
        )}

        {/* Consent Checkbox */}
        <div className="pt-2">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={formData.consent}
              onChange={(e) => setFormData({ ...formData, consent: e.target.checked })}
              className="mt-0.5 w-4 h-4 text-blue-600 border-slate-300 rounded focus:ring-blue-500"
            />
            <span className="text-xs text-slate-500 leading-normal">
              I consent to Athree Hospital contacting me regarding my appointment via phone call or WhatsApp. Your privacy is protected under patient confidentiality guidelines.
            </span>
          </label>
          {errors.consent && <p className="text-rose-500 text-xs mt-1">{errors.consent}</p>}
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full py-3.5 px-6 bg-blue-900 hover:bg-blue-800 text-white font-semibold text-sm rounded-xl transition-all shadow-md hover:shadow-lg flex items-center justify-center gap-2 group disabled:opacity-70 cursor-pointer"
        >
          {isSubmitting ? (
            <span className="inline-flex items-center gap-2">
              <svg className="animate-spin h-4 w-4 text-white" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
              </svg>
              Submitting Request...
            </span>
          ) : (
            <>
              Submit Appointment Request
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
            </>
          )}
        </button>
      </div>
    </form>
  );
};
