// Empty means "same origin", which is how the deployed build runs: one server
// hosts both the API and these pages. In development Vite is on another port,
// so VITE_API_URL points at the backend.
const API_URL = import.meta.env.VITE_API_URL ?? '';

/** Thrown for any non-2xx response, carrying the backend's safe message. */
export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request(path, options = {}) {
  // credentials: the login cookie is httpOnly, so it only travels if asked for.
  const res = await fetch(`${API_URL}${path}`, { credentials: 'include', ...options });
  const body = await res.json().catch(() => null);

  if (!res.ok) {
    throw new ApiError(body?.error?.message || 'Something went wrong.', res.status);
  }
  return body;
}

/**
 * Uploads the participant's selfie(s) to a public event-link search. Uses XHR
 * rather than fetch so the upload progress is real: phone photos are several
 * megabytes. The flow sends one selfie; the array shape supports more.
 */
function searchByLink(token, selfies, { onUploadProgress } = {}) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    selfies.forEach((file, index) => form.append(`selfie${index + 1}`, file));

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_URL}/api/e/${token}/search`);
    xhr.withCredentials = true;

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onUploadProgress?.(event.loaded / event.total);
    });

    xhr.addEventListener('load', () => {
      let body = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* handled below */
      }

      if (xhr.status >= 200 && xhr.status < 300) resolve(body);
      else reject(new ApiError(body?.error?.message || 'Something went wrong.', xhr.status));
    });

    xhr.addEventListener('error', () => reject(new ApiError('Could not reach the server.', 0)));
    xhr.send(form);
  });
}

export const api = {
  me: () => request('/api/auth/me'),
  logout: () => request('/api/auth/logout', { method: 'POST' }),

  // Exchange a Supabase access token for the backend's httpOnly session cookie.
  exchangeSession: (accessToken) =>
    request('/api/auth/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ access_token: accessToken }),
    }),

  // Public participant flow (no account) — by event share link.
  eventByLink: (token) => request(`/api/e/${token}`),
  searchByLink,

  results: (searchId) => request(`/api/searches/${searchId}`),

  // Organizer — any signed-in user manages their own organization's events.
  adminEvents: () => request('/api/admin/events'),
  createEvent: (title, eventDate) =>
    request('/api/admin/events', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title, eventDate }),
    }),
  publishEvent: (eventId) => request(`/api/admin/events/${eventId}/publish`, { method: 'POST' }),
  unpublishEvent: (eventId) => request(`/api/admin/events/${eventId}/unpublish`, { method: 'POST' }),
  extendEvent: (eventId, days = 15) =>
    request(`/api/admin/events/${eventId}/extend`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ days }),
    }),
  deleteEvent: (eventId) => request(`/api/admin/events/${eventId}`, { method: 'DELETE' }),
  syncEvent: (eventId) => request(`/api/admin/events/${eventId}/sync`, { method: 'POST' }),
  driveServiceAccount: () => request('/api/admin/drive/service-account'),
  connectDrive: (eventId, folderUrl) =>
    request(`/api/admin/events/${eventId}/drive`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ folderUrl }),
    }),
  verifyDrive: (eventId) => request(`/api/admin/events/${eventId}/drive/verify`, { method: 'POST' }),
  addEventMember: (eventId, email) =>
    request(`/api/admin/events/${eventId}/members`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email }),
    }),
  indexEvent: (eventId) => request(`/api/admin/events/${eventId}/index`, { method: 'POST' }),

  // Browser-side indexing: the organizer's device runs the face pipeline.
  drivePhotos: (eventId) => request(`/api/admin/events/${eventId}/drive/photos`),
  submitBrowserIndex: (eventId, payload) =>
    request(`/api/admin/events/${eventId}/index/browser`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
    }),
  modelBuffer: async (name) => {
    const r = await fetch(`${API_URL}/api/admin/models/${name}`, { credentials: 'include' });
    if (!r.ok) throw new ApiError('Could not load the face model.', r.status);
    return r.arrayBuffer();
  },
  drivePhotoBlob: async (eventId, fileId, name) => {
    const r = await fetch(`${API_URL}/api/admin/events/${eventId}/drive/file/${fileId}?name=${encodeURIComponent(name)}`, { credentials: 'include' });
    if (!r.ok) throw new ApiError('Could not load a photo.', r.status);
    return r.blob();
  },

  // Platform super-admin.
  platformStats: () => request('/api/platform/stats'),
  platformOrgs: () => request('/api/platform/organizations'),
  suspendOrg: (orgId, suspended) =>
    request(`/api/platform/organizations/${orgId}/suspend`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ suspended }),
    }),
  platformSettings: () => request('/api/platform/settings'),
  setPlatformSetting: (key, value) =>
    request('/api/platform/settings', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, value }),
    }),

  // Photo bytes come through the backend; the browser sends the login cookie
  // automatically. No Google Drive URL is ever involved.
  photoUrl: (searchId, photoId) => `${API_URL}/api/searches/${searchId}/photos/${photoId}`,
  downloadUrl: (searchId, photoId) =>
    `${API_URL}/api/searches/${searchId}/photos/${photoId}/download`,

  // Small private WebP preview, for gallery thumbnails and the grid. The viewer
  // and downloads keep using photoUrl/downloadUrl (full Drive originals).
  previewUrl: (searchId, photoId) =>
    `${API_URL}/api/searches/${searchId}/photos/${photoId}/preview`,

  // Browser-side indexing uploads a bounded WebP preview per photo so the
  // participant gallery has thumbnails to paint instantly. Non-fatal: the
  // caller treats a failure as "no preview, carry on".
  uploadPreview: async (eventId, driveFileId, name, blob, mimeType = '') => {
    const form = new FormData();
    form.append('preview', blob, 'preview.webp');
    // mimeType is the ORIGINAL photo's type: a preview can arrive before the
    // embeddings batch has created the photo row, so the server may need it to
    // create that row with a valid (NOT NULL) mime_type.
    const q =
      `driveFileId=${encodeURIComponent(driveFileId)}` +
      `&name=${encodeURIComponent(name)}` +
      (mimeType ? `&mimeType=${encodeURIComponent(mimeType)}` : '');
    const r = await fetch(
      `${API_URL}/api/admin/events/${eventId}/photos/preview?${q}`,
      { method: 'POST', credentials: 'include', body: form },
    );
    if (!r.ok) throw new ApiError('Could not upload a preview.', r.status);
    return true;
  },
};
