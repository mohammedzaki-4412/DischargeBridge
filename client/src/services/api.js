import { supabase } from './supabase.js';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

async function getAccessToken() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token || null;
}

/**
 * Shared API request wrapper.
 * Automatically attaches the authenticated patient's Supabase access token.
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
      ...(rest.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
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

/**
 * Uploads a PDF or image file to POST /api/documents/upload with real progress tracking.
 */
export async function uploadDocument(file, onProgress) {
  const token = await getAccessToken();
  const formData = new FormData();
  formData.append('file', file);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE_URL}/documents/upload`);

    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && typeof onProgress === 'function') {
        const percent = Math.round((event.loaded / event.total) * 100);
        onProgress(percent);
      }
    };

    xhr.onload = () => {
      let payload = null;
      try {
        payload = JSON.parse(xhr.responseText);
      } catch {
        payload = null;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(payload);
      } else {
        const message =
          payload?.error?.message || `Upload failed (${xhr.status})`;
        const err = new Error(message);
        err.code = payload?.error?.code || 'UPLOAD_ERROR';
        err.status = xhr.status;
        reject(err);
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading document. Check API connection.'));
    };

    xhr.send(formData);
  });
}

export function listDocuments() {
  return apiRequest('/documents');
}

export function getDocument(documentId) {
  return apiRequest(`/documents/${documentId}`);
}

export function deleteDocument(documentId) {
  return apiRequest(`/documents/${documentId}`, { method: 'DELETE' });
}

export function extractDocument(documentId) {
  return apiRequest(`/documents/${documentId}/extract`, { method: 'POST' });
}

export function confirmPlan(extractionId, confirmedFields) {
  return apiRequest(`/plans/${extractionId}/confirm`, {
    method: 'POST',
    body: JSON.stringify({ confirmedFields }),
  });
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
