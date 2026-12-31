const BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message, { status = 500, code = 'API_ERROR', data = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export function getApiBaseUrl() {
  return BASE_URL;
}

export async function requestJson(path, options = {}) {
  const url = `${BASE_URL}${path}`;
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
    });
  } catch (err) {
    throw new ApiError(
      'Unable to reach the backend server. Verify the API server is running on ' + BASE_URL,
      { status: 0, code: 'NETWORK_ERROR' }
    );
  }

  let data = null;
  const text = await response.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const message =
      data?.error?.message ||
      data?.answer ||
      `Request failed with HTTP ${response.status}`;
    throw new ApiError(message, {
      status: response.status,
      code: data?.error?.code || 'HTTP_ERROR',
      data,
    });
  }

  return data;
}
