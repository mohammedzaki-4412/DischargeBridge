import { supabase } from './supabase.js';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

async function getAccessToken() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token || null;
}

/**
 * Shared API request wrapper.
 * Automatically attaches the authenticated user's Supabase access token.
 */
export async function apiRequest(path, options = {}) {
  const { headers = {}, skipAuth = false, ...rest } = options;

  let authHeaders = {};
  if (!skipAuth) {
    const token = await getAccessToken();
    if (token) {
      authHeaders = { Authorization: `Bearer ${token}` };
    }
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
      ...headers,
    },
    ...rest,
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.error?.message || `Request failed (${response.status})`;
    const error = new Error(message);
    error.code = payload?.error?.code || 'REQUEST_ERROR';
    error.status = response.status;
    error.details = payload?.error?.details;
    throw error;
  }

  return payload;
}

export function checkHealth() {
  return apiRequest('/health', { skipAuth: true });
}

export function fetchCurrentUser() {
  return apiRequest('/auth/me');
}

export function listDocuments() {
  return apiRequest('/documents');
}

export function getDocument(documentId) {
  return apiRequest(`/documents/${documentId}`);
}

export function getActivePlan() {
  return apiRequest('/plans/active');
}

export function getDashboard() {
  return apiRequest('/dashboard');
}

export function listReminders() {
  return apiRequest('/reminders');
}

export function createReminder(data) {
  return apiRequest('/reminders', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function updateReminderStatus(reminderId, status) {
  return apiRequest(`/reminders/${reminderId}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export function deleteReminder(reminderId) {
  return apiRequest(`/reminders/${reminderId}`, {
    method: 'DELETE',
  });
}

export function askChatbot(question, planId) {
  return apiRequest('/chat', {
    method: 'POST',
    body: JSON.stringify({ question, ...(planId ? { planId } : {}) }),
  });
}

export function switchDemoRole(role) {
  return apiRequest('/auth/demo-role', {
    method: 'POST',
    body: JSON.stringify({ role }),
  });
}

// Patient Recovery & Daily Check-In APIs
export function getRecoveryOverview() {
  return apiRequest('/recovery/overview');
}

export function submitRecoveryCheckIn(data) {
  return apiRequest('/recovery/check-ins', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function attestApprovedPlan(planId) {
  return apiRequest(`/recovery/plans/${planId}/attest`, {
    method: 'POST',
  });
}

// Hospital Clinician Portal APIs
export function listClinicianCases(status = 'all') {
  return apiRequest(`/clinician/cases?status=${encodeURIComponent(status)}`);
}

export function getClinicianCase(caseId) {
  return apiRequest(`/clinician/cases/${caseId}`);
}

export function saveClinicianDraft(caseId, extractedFields, notes) {
  return apiRequest(`/clinician/cases/${caseId}/draft`, {
    method: 'PUT',
    body: JSON.stringify({ extractedFields, notes }),
  });
}

export function resolveCaseConflict(caseId, conflictId, resolutionChoice, resolutionNote) {
  return apiRequest(`/clinician/cases/${caseId}/conflicts/${conflictId}/resolve`, {
    method: 'POST',
    body: JSON.stringify({ resolutionChoice, resolutionNote }),
  });
}

export function retryCaseExtraction(caseId) {
  return apiRequest(`/clinician/cases/${caseId}/retry-extraction`, {
    method: 'POST',
  });
}

export function approveClinicianPlan(caseId, confirmedFields, clinicianNotes) {
  return apiRequest(`/clinician/cases/${caseId}/approve`, {
    method: 'POST',
    body: JSON.stringify({ confirmedFields, clinicianNotes }),
  });
}

export function rejectClinicianPlan(caseId, reason) {
  return apiRequest(`/clinician/cases/${caseId}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

// Hospital Coordinator Dashboard & Integration Status APIs
export function getCoordinatorDashboard() {
  return apiRequest('/coordinator/dashboard');
}

export function reassessMonitoring() {
  return apiRequest('/coordinator/reassess', { method: 'POST' });
}

export function refreshCaseAiSummary(caseId) {
  return apiRequest(`/coordinator/cases/${caseId}/ai-summary`, { method: 'POST' });
}

export function acknowledgeAlert(alertId, notes) {
  return apiRequest(`/coordinator/alerts/${alertId}/acknowledge`, {
    method: 'POST',
    body: JSON.stringify({ notes }),
  });
}

export function resolveAlert(alertId, notes) {
  return apiRequest(`/coordinator/alerts/${alertId}/resolve`, {
    method: 'POST',
    body: JSON.stringify({ notes }),
  });
}

export function logStaffAction(caseId, actionType, notes) {
  return apiRequest(`/coordinator/cases/${caseId}/actions`, {
    method: 'POST',
    body: JSON.stringify({ actionType, notes }),
  });
}

export function getHospitalIntegrationStatus() {
  return apiRequest('/integrations/hospital/status');
}

export function listIntegrationEvents() {
  return apiRequest('/integrations/hospital/events');
}

export function simulateHospitalDischarge(payload = {}) {
  return apiRequest('/integrations/hospital/simulate-discharge', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
