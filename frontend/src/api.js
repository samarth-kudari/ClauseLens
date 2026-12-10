const API_BASE_URL =
  import.meta.env.VITE_API_URL ?? (import.meta.env.PROD ? '' : 'http://localhost:8000')

function buildApiUrl(path) {
  if (API_BASE_URL) {
    return new URL(`${API_BASE_URL}${path}`)
  }
  return new URL(path, window.location.origin)
}

async function parseErrorMessage(response, fallback) {
  try {
    const data = await response.json()
    if (data?.detail) return typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)
    if (data?.message) return data.message
  } catch {
    // Ignore non-JSON bodies
  }
  return `${fallback} (${response.status})`
}

export async function fetchHealth(signal) {
  const response = await fetch(`${API_BASE_URL}/health`, { signal })
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Health check failed'))
  }
  return response.json()
}

export async function fetchStats(signal) {
  const response = await fetch(`${API_BASE_URL}/api/stats`, { signal })
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to load stats'))
  }
  return response.json()
}

export async function fetchSubjects(signal) {
  const response = await fetch(`${API_BASE_URL}/api/subjects`, { signal })
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to load workspaces'))
  }
  return response.json()
}

export async function fetchDocuments(subject, signal) {
  const url = buildApiUrl('/api/documents')
  url.searchParams.set('subject', subject)
  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to load documents'))
  }
  return response.json()
}

export function uploadDocuments(subject, files, onProgress) {
  return new Promise((resolve, reject) => {
    const formData = new FormData()
    formData.append('subject', subject)
    for (const file of files) {
      formData.append('files[]', file)
    }

    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API_BASE_URL}/api/documents/upload`)

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && typeof onProgress === 'function') {
        const percent = Math.round((event.loaded / event.total) * 100)
        onProgress(percent)
      }
    }

    xhr.onload = () => {
      let body = {}
      try {
        body = JSON.parse(xhr.responseText || '{}')
      } catch {
        body = {}
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(body)
      } else {
        reject(new Error(body.detail || `Upload failed (${xhr.status})`))
      }
    }

    xhr.onerror = () => {
      reject(new Error('Network error while uploading files. Check that the backend is running.'))
    }

    xhr.send(formData)
  })
}

export async function deleteDocument(subject, fileName) {
  const url = buildApiUrl('/api/documents')
  url.searchParams.set('subject', subject)
  url.searchParams.set('file_name', fileName)
  const response = await fetch(url, { method: 'DELETE' })
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to delete document'))
  }
  return response.json()
}

export async function sendChatMessage({ sessionId, message, subject, language, mode, ecoMode }) {
  const response = await fetch(`${API_BASE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      session_id: sessionId,
      message,
      subject,
      language,
      mode,
      eco_mode: ecoMode,
    }),
  })
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to analyze document'))
  }
  return response.json()
}

export async function fetchSessions(signal) {
  const response = await fetch(`${API_BASE_URL}/api/sessions`, { signal })
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to load briefs'))
  }
  return response.json()
}

export async function createSession({ subject = 'Contracts', language = 'English', title = 'New Brief' } = {}) {
  const response = await fetch(`${API_BASE_URL}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subject, language, title }),
  })
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to create brief'))
  }
  return response.json()
}

export async function fetchSessionThread(sessionId, signal) {
  const response = await fetch(`${API_BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}`, { signal })
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to load brief thread'))
  }
  return response.json()
}

export async function updateSessionPreferences(sessionId, { subject, language }) {
  const response = await fetch(`${API_BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subject, language }),
  })
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to update brief preferences'))
  }
  return response.json()
}

export async function clearSessionMessages(sessionId) {
  const response = await fetch(
    `${API_BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/messages`,
    { method: 'DELETE' }
  )
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to clear brief'))
  }
  return response.json()
}

export async function exportSessionFile(sessionId, format) {
  const url = buildApiUrl(`/api/sessions/${encodeURIComponent(sessionId)}/export`)
  url.searchParams.set('format', format)
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Failed to export brief'))
  }

  const blob = await response.blob()
  const disposition = response.headers.get('Content-Disposition') || ''
  const match = disposition.match(/filename="?([^"]+)"?/i)
  const filename = match?.[1] || `clauselens-brief.${format}`

  const objectUrl = URL.createObjectURL(blob)
  try {
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
  return filename
}

export async function transcribeAudio(audioBlob, language) {
  const formData = new FormData()
  formData.append('audio', audioBlob, 'recording.webm')
  if (language) {
    formData.append('language', language)
  }

  const response = await fetch(`${API_BASE_URL}/api/voice/transcribe`, {
    method: 'POST',
    body: formData,
  })
  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Voice transcription failed'))
  }
  return response.json()
}

export { API_BASE_URL }
