import React, { useState, useEffect, useCallback } from 'react';
import { AppointmentRecord } from '../types/hospital';
import { SeoHead } from '../components/SeoHead';
import {
  Lock,
  Search,
  RefreshCw,
  CheckCircle2,
  Clock,
  ShieldCheck,
  LogOut,
  Phone,
  Calendar,
  FileText,
  AlertCircle
} from 'lucide-react';

export const StaffAppointmentsPage: React.FC = () => {
  // Token kept strictly in React memory (never localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authConfigured, setAuthConfigured] = useState<boolean | null>(null);
  const [storageEngine, setStorageEngine] = useState<string>('');
  const [passcodeInput, setPasscodeInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [referenceQuery, setReferenceQuery] = useState('');
  const [mobileQuery, setMobileQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/staff/auth-status')
      .then((r) => r.json())
      .then((data) => {
        if (data.success) {
          setAuthConfigured(Boolean(data.configured));
          setStorageEngine(data.storageEngine || '');
        } else {
          setAuthConfigured(true);
        }
      })
      .catch(() => {
        setAuthConfigured(true);
      });
  }, []);

  const fetchAppointments = useCallback(async () => {
    if (!authToken) return;
    setLoading(true);
    setFetchError(null);

    try {
      const params = new URLSearchParams();
      if (referenceQuery.trim()) params.set('reference', referenceQuery.trim());
      if (mobileQuery.trim()) params.set('mobile', mobileQuery.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);

      const response = await fetch(`/api/appointments?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${authToken}`
        }
      });

      if (response.status === 401) {
        setAuthToken(null);
        setAuthError('Session expired. Please sign in again.');
        return;
      }

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Failed to load appointments.');
      }

      setAppointments(data.appointments || []);
    } catch (err: any) {
      setFetchError(err?.message || 'Unable to load appointment records.');
    } finally {
      setLoading(false);
    }
  }, [authToken, referenceQuery, mobileQuery, statusFilter]);

  useEffect(() => {
    if (authToken) {
      fetchAppointments();
    }
  }, [authToken, fetchAppointments]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (!passcodeInput.trim()) {
      setAuthError('Please enter a passcode.');
      return;
    }

    setAuthLoading(true);
    try {
      const endpoint = authConfigured === false ? '/api/staff/claim' : '/api/staff/login';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcodeInput.trim() })
      });

      const data = await response.json();
      if (!response.ok || !data.success || !data.token) {
        throw new Error(data.message || 'Authentication failed.');
      }

      setAuthToken(data.token);
      setAuthConfigured(true);
      setPasscodeInput('');
    } catch (err: any) {
      setAuthError(err?.message || 'Invalid credentials.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleStatusUpdate = async (id: string, newStatus: 'pending' | 'confirmed' | 'completed') => {
    if (!authToken) return;
    setUpdatingId(id);
    try {
      const response = await fetch(`/api/appointments/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({ status: newStatus })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Could not update status.');
      }

      setAppointments((prev) =>
        prev.map((item) => (item.id === id ? { ...item, status: newStatus, updated_at: data.appointment.updated_at } : item))
      );
    } catch (err: any) {
      setFetchError(err?.message || 'Failed to update status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleLogout = async () => {
    if (authToken) {
      await fetch('/api/staff/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` }
      }).catch(() => {});
    }
    setAuthToken(null);
    setAppointments([]);
  };

  if (!authToken) {
    return (
      <div className="min-h-[80vh] bg-slate-50 py-14 px-4 flex items-center justify-center">
        <SeoHead
          title="Staff Appointment Portal | Athree Hospital Bengaluru"
          description="Authorized hospital staff portal for managing patient appointment requests."
        />
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-lg p-6 sm:p-8">
          <div className="w-12 h-12 rounded-xl bg-blue-950 text-cyan-400 flex items-center justify-center mb-4">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            {authConfigured === false ? 'Initialize Staff Admin Passcode' : 'Hospital Staff Portal'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1 mb-6">
            {authConfigured === false
              ? 'First-time setup: Choose a secure staff passcode (minimum 6 characters) to protect patient appointment records, or set STAFF_ADMIN_PASSCODE in environment variables.'
              : 'Authorized Athree Hospital personnel only. Enter your staff passcode to view and manage patient appointments.'}
          </p>

          {authError && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{authError}</span>
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {authConfigured === false ? 'Create Staff Passcode' : 'Staff Passcode'}
              </label>
              <input
                type="password"
                autoComplete="current-password"
                placeholder={authConfigured === false ? 'Minimum 6 characters' : 'Enter staff passcode'}
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 text-slate-900"
              />
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-3 px-5 bg-blue-900 hover:bg-blue-800 text-white font-semibold text-sm rounded-xl transition-colors shadow-sm cursor-pointer disabled:opacity-60"
            >
              {authLoading
                ? 'Verifying...'
                : authConfigured === false
                ? 'Save Passcode & Open Portal'
                : 'Sign In to Staff Portal'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 py-8 sm:py-12">
      <SeoHead
        title="Manage Appointments | Athree Hospital Staff Portal"
        description="Authorized hospital staff portal for managing patient appointment requests."
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Top bar */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-cyan-700">
              <ShieldCheck className="w-4 h-4 text-cyan-600" />
              <span>Authorized Staff Portal · {storageEngine === 'supabase-postgresql' ? 'Supabase PostgreSQL' : 'Persistent Storage'}</span>
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900 mt-0.5">
              Patient Appointment Requests
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={fetchAppointments}
              disabled={loading}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Search by Booking Reference
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="e.g. ATH-20261203-1234"
                value={referenceQuery}
                onChange={(e) => setReferenceQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Search by Mobile Number
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="e.g. 9876543210"
                value={mobileQuery}
                onChange={(e) => setMobileQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Filter by Status
            </label>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              {(['all', 'pending', 'confirmed', 'completed'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`flex-1 py-1.5 px-2 text-xs font-semibold rounded-lg capitalize transition-colors cursor-pointer ${
                    statusFilter === st
                      ? 'bg-white text-blue-950 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>

        {fetchError && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs sm:text-sm flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
        )}

        {/* Appointment Records List */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Showing <strong className="text-slate-900">{appointments.length}</strong> appointment records</span>
          </div>

          {loading ? (
            <div className="p-12 text-center text-sm text-slate-500">Loading appointments...</div>
          ) : appointments.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500">
              No appointment records match the current filters.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {appointments.map((apt) => (
                <div
                  key={apt.id}
                  className="p-4 sm:p-5 hover:bg-slate-50/70 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2.5 text-xs">
                      <span className="font-mono font-bold text-blue-950 bg-blue-50 px-2.5 py-0.5 rounded-md border border-blue-200">
                        {apt.booking_reference}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-semibold text-slate-800">{apt.treatment_title}</span>
                      <span className="text-slate-400">·</span>
                      <span
                        className={`font-semibold capitalize ${
                          apt.status === 'confirmed'
                            ? 'text-emerald-700'
                            : apt.status === 'completed'
                            ? 'text-blue-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {apt.status}
                      </span>
                    </div>

                    <div className="text-base font-bold text-slate-900 flex flex-wrap items-center gap-3">
                      <span>{apt.patient_name}</span>
                      <a
                        href={`tel:+91${apt.mobile_number}`}
                        className="text-xs font-semibold text-blue-900 hover:underline inline-flex items-center gap-1"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        +91 {apt.mobile_number}
                      </a>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        Preferred Date: <strong>{apt.preferred_date}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        Slot: <strong>{apt.preferred_time}</strong>
                      </span>
                      <span className="text-slate-400">
                        Submitted: {new Date(apt.created_at).toLocaleString()}
                      </span>
                    </div>

                    {apt.notes && (
                      <div className="pt-1 text-xs text-slate-600 flex items-start gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                        <span>{apt.notes}</span>
                      </div>
                    )}
                  </div>

                  {/* Status Controls */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {(['pending', 'confirmed', 'completed'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={updatingId === apt.id || apt.status === st}
                        onClick={() => handleStatusUpdate(apt.id, st)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer ${
                          apt.status === st
                            ? st === 'confirmed'
                              ? 'bg-emerald-600 text-white'
                              : st === 'completed'
                              ? 'bg-blue-900 text-white'
                              : 'bg-amber-500 text-slate-950'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                        } disabled:opacity-60`}
                      >
                        {apt.status === st && <CheckCircle2 className="w-3 h-3 inline mr-1" />}
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
