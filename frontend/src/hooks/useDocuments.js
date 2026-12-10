import { useCallback, useEffect, useState } from 'react'
import { deleteDocument, fetchDocuments, fetchSubjects, uploadDocuments } from '../api'

const MAX_FILE_BYTES = 20 * 1024 * 1024
const ALLOWED_EXTS = ['.pdf', '.txt', '.md']
const DEFAULT_WORKSPACES = ['Contracts', 'HR & Policies', 'Insurance']

export function useDocuments(addToast) {
  const [subjects, setSubjects] = useState(DEFAULT_WORKSPACES)
  const [activeSubject, setActiveSubject] = useState('Contracts')
  const [documents, setDocuments] = useState([])
  const [isLoadingDocs, setIsLoadingDocs] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(null)
  const [deletingFile, setDeletingFile] = useState(null)

  const sortWorkspaces = useCallback((list) => {
    const unique = Array.from(new Set(list))
    return unique.sort((a, b) => {
      const ia = DEFAULT_WORKSPACES.indexOf(a)
      const ib = DEFAULT_WORKSPACES.indexOf(b)
      if (ia !== -1 && ib !== -1) return ia - ib
      if (ia !== -1) return -1
      if (ib !== -1) return 1
      return a.localeCompare(b)
    })
  }, [])

  const loadSubjects = useCallback(
    async (signal) => {
      try {
        const data = await fetchSubjects(signal)
        if (Array.isArray(data?.subjects) && data.subjects.length > 0) {
          setSubjects((prev) => sortWorkspaces([...prev, ...data.subjects]))
        }
      } catch (err) {
        if (err.name !== 'AbortError') {
          // Keep default workspaces while backend boots
        }
      }
    },
    [sortWorkspaces]
  )

  const loadDocuments = useCallback(
    async (subject, signal) => {
      if (!subject) return
      setIsLoadingDocs(true)
      try {
        const data = await fetchDocuments(subject, signal)
        setDocuments(data?.documents || [])
      } catch (err) {
        if (err.name !== 'AbortError') {
          setDocuments([])
          addToast({
            type: 'error',
            title: 'Could not load documents',
            message: err.message,
          })
        }
      } finally {
        setIsLoadingDocs(false)
      }
    },
    [addToast]
  )

  useEffect(() => {
    const controller = new AbortController()
    loadSubjects(controller.signal)
    return () => controller.abort()
  }, [loadSubjects])

  useEffect(() => {
    const controller = new AbortController()
    loadDocuments(activeSubject, controller.signal)
    return () => controller.abort()
  }, [activeSubject, loadDocuments])

  const addSubject = useCallback(
    (rawName) => {
      const cleaned = rawName.trim().replace(/\s+/g, ' ')
      if (!cleaned) return false
      setSubjects((prev) => sortWorkspaces([...prev, cleaned]))
      const existing = subjects.find((s) => s.toLowerCase() === cleaned.toLowerCase())
      setActiveSubject(existing || cleaned)
      return true
    },
    [sortWorkspaces, subjects]
  )

  const uploadFiles = useCallback(
    async (fileList) => {
      const files = Array.from(fileList || [])
      if (files.length === 0) return

      for (const file of files) {
        const lower = file.name.toLowerCase()
        if (!ALLOWED_EXTS.some((ext) => lower.endsWith(ext))) {
          addToast({
            type: 'error',
            title: 'Unsupported file type',
            message: `"${file.name}" is unsupported. Upload .pdf, .md, or .txt documents.`,
          })
          return
        }
        if (file.size > MAX_FILE_BYTES) {
          addToast({
            type: 'error',
            title: 'File too large',
            message: `"${file.name}" exceeds the 20 MB limit.`,
          })
          return
        }
      }

      setIsUploading(true)
      setUploadProgress(0)
      try {
        const result = await uploadDocuments(activeSubject, files, (pct) => {
          setUploadProgress(pct)
        })

        if (result.warning) {
          addToast({
            type: 'warning',
            title: 'Document warning',
            message: result.warning,
            duration: 9000,
          })
        }

        if (result.files_processed > 0) {
          addToast({
            type: 'success',
            title: 'Vault updated',
            message: `Indexed ${result.files_processed} file(s) (${result.chunks_indexed} chunks) into ${activeSubject}.`,
          })
        }

        await loadDocuments(activeSubject)
        await loadSubjects()
      } catch (err) {
        addToast({
          type: 'error',
          title: 'Upload failed',
          message: err.message,
        })
      } finally {
        setIsUploading(false)
        setUploadProgress(null)
      }
    },
    [activeSubject, addToast, loadDocuments, loadSubjects]
  )

  const removeDocument = useCallback(
    async (fileName) => {
      setDeletingFile(fileName)
      try {
        await deleteDocument(activeSubject, fileName)
        setDocuments((prev) => prev.filter((doc) => doc.file_name !== fileName))
        addToast({
          type: 'success',
          title: 'File removed',
          message: `Removed "${fileName}" from ${activeSubject}.`,
        })
      } catch (err) {
        addToast({
          type: 'error',
          title: 'Delete failed',
          message: err.message,
        })
      } finally {
        setDeletingFile(null)
      }
    },
    [activeSubject, addToast]
  )

  return {
    subjects,
    activeSubject,
    setActiveSubject,
    addSubject,
    documents,
    isLoadingDocs,
    isUploading,
    uploadProgress,
    deletingFile,
    uploadFiles,
    removeDocument,
  }
}
