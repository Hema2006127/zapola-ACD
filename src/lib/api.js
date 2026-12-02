export async function apiRequest(url, options = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = isFormData
    ? options.headers || {}
    : {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      };

  const res = await fetch(url, {
    credentials: 'include',
    ...options,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    // Non-JSON failure = the API itself wasn't reached (e.g. not deployed / gateway error)
    const fallback =
      res.status === 404 && !data
        ? 'تعذر الاتصال بالخادم (API غير متاح)'
        : res.status === 413
        ? 'حجم الملف أكبر من المسموح'
        : `حدث خطأ غير متوقع (${res.status})`;
    const err = new Error(data?.error || fallback);
    err.status = res.status;
    throw err;
  }
  return data;
}
