import hashlib
import os
from contextlib import asynccontextmanager

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field
from starlette.datastructures import UploadFile as StarletteUploadFile

from db import (
    clear_session_messages,
    count_session_messages,
    create_session,
    ensure_session,
    get_cached_answer,
    get_credit_stats,
    get_recent_messages,
    get_session,
    get_session_with_messages,
    init_db,
    invalidate_subject_cache,
    list_sessions,
    record_credit_event,
    save_message,
    set_cached_answer,
    update_session_meta,
    update_session_title,
)
from export import export_markdown, export_pdf, export_text
from ingest import process_pdf_uploads
from rag import (
    ANALYSIS_MODES,
    MIN_SIMILARITY,
    OUTSIDE_MATERIAL_REPLY,
    RAGError,
    _fallback_title,
    delete_document,
    generate_grounded_answer,
    generate_session_title,
    get_workspace_fingerprint,
    list_documents,
    list_subjects,
    normalize_mode,
    normalize_subject,
    retrieve_top_chunks,
)
from voice import VoiceError, transcribe_audio_bytes

load_dotenv()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="ClauseLens API",
    description="Credit-efficient legal, policy & SOP document analyst grounded in uploaded files.",
    version="1.0.0",
    lifespan=lifespan,
)

cors_origins_env = os.getenv("CORS_ORIGINS", "http://localhost:5173")
cors_origins = [origin.strip() for origin in cors_origins_env.split(",") if origin.strip()]
vercel_url = (os.getenv("VERCEL_URL") or "").strip()
if vercel_url:
    cors_origins.append(f"https://{vercel_url}")

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    session_id: str = Field(..., min_length=1, max_length=128)
    message: str = Field(..., min_length=1, max_length=8000)
    subject: str = Field(default="Contracts", min_length=1, max_length=80)
    language: str = Field(default="English", min_length=1, max_length=40)
    mode: str = Field(default="qa", min_length=1, max_length=32)
    eco_mode: bool = Field(default=True)


class CreateSessionRequest(BaseModel):
    id: str | None = Field(default=None, max_length=128)
    title: str = Field(default="New Brief", min_length=1, max_length=120)
    subject: str = Field(default="Contracts", min_length=1, max_length=80)
    language: str = Field(default="English", min_length=1, max_length=40)


class UpdateSessionRequest(BaseModel):
    subject: str | None = Field(default=None, min_length=1, max_length=80)
    language: str | None = Field(default=None, min_length=1, max_length=40)


def _build_cache_key(subject: str, message: str, language: str, mode: str, eco_mode: bool) -> str:
    norm_msg = " ".join(message.strip().lower().split())
    raw = f"{subject.lower()}|{mode}|{language.strip().lower()}|{'eco' if eco_mode else 'deep'}|{norm_msg}"
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()


@app.exception_handler(RAGError)
async def rag_error_handler(_request: Request, exc: RAGError):
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.message})


@app.exception_handler(VoiceError)
async def voice_error_handler(_request: Request, exc: VoiceError):
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.message})


@app.get("/health")
def health_check():
    """Verify the backend service is running."""
    return {"status": "ok", "service": "clauselens-backend"}


@app.get("/api/stats")
def credit_stats():
    """Return cumulative API credit-saving statistics."""
    init_db()
    return {"stats": get_credit_stats(), "modes": list(ANALYSIS_MODES.keys())}


@app.get("/api/subjects")
def get_subjects():
    """Return available workspaces derived from persisted ChromaDB collections."""
    return {"subjects": list_subjects()}


@app.post("/api/documents/upload")
async def upload_documents(request: Request):
    """Upload one or more PDF/TXT/MD files for a workspace and index into ChromaDB."""
    form = await request.form()
    subject_val = form.get("subject")
    if not isinstance(subject_val, str) or not subject_val.strip():
        raise HTTPException(status_code=400, detail="A valid 'subject' workspace field is required.")

    raw_files = [*form.getlist("files[]"), *form.getlist("files")]
    uploads: list[UploadFile] = [
        item for item in raw_files if isinstance(item, (UploadFile, StarletteUploadFile))
    ]

    if not uploads:
        raise HTTPException(status_code=400, detail="No document files were provided in 'files[]'.")

    init_db()
    return await process_pdf_uploads(uploads, subject_val)


@app.get("/api/documents")
def get_documents(subject: str = Query(..., min_length=1)):
    """List all indexed files for the requested workspace."""
    clean_subject = normalize_subject(subject)
    docs = list_documents(clean_subject)
    return {"subject": clean_subject, "documents": docs}


@app.delete("/api/documents")
def remove_document_query(
    subject: str = Query(..., min_length=1),
    file_name: str = Query(..., min_length=1),
):
    """Delete all indexed chunks for a file in the given workspace."""
    init_db()
    clean_subject = normalize_subject(subject)
    deleted_count = delete_document(clean_subject, file_name)
    invalidate_subject_cache(clean_subject)
    return {
        "deleted": True,
        "subject": clean_subject,
        "file_name": file_name,
        "chunks_deleted": deleted_count,
    }


@app.delete("/api/documents/{file_name}")
def remove_document_path(
    file_name: str,
    subject: str = Query(..., min_length=1),
):
    """Delete all indexed chunks for a file via path parameter."""
    init_db()
    clean_subject = normalize_subject(subject)
    deleted_count = delete_document(clean_subject, file_name)
    invalidate_subject_cache(clean_subject)
    return {
        "deleted": True,
        "subject": clean_subject,
        "file_name": file_name,
        "chunks_deleted": deleted_count,
    }


@app.get("/api/sessions")
def get_sessions():
    """List all saved review threads, newest first."""
    init_db()
    return {"sessions": list_sessions()}


@app.post("/api/sessions", status_code=201)
def post_session(payload: CreateSessionRequest | None = None):
    """Create a new persistent review session."""
    init_db()
    data = payload or CreateSessionRequest()
    clean_subject = normalize_subject(data.subject)
    return create_session(
        session_id=data.id,
        title=data.title,
        subject=clean_subject,
        language=data.language.strip() or "English",
    )


@app.get("/api/sessions/{session_id}")
def get_session_thread(session_id: str):
    """Return a session and its full message history."""
    init_db()
    session = get_session_with_messages(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail=f"Session '{session_id}' not found.")
    return session


@app.patch("/api/sessions/{session_id}")
def patch_session(session_id: str, payload: UpdateSessionRequest):
    """Update workspace or language preference on a saved session."""
    init_db()
    session = get_session(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail=f"Session '{session_id}' not found.")
    clean_subject = normalize_subject(payload.subject) if payload.subject else None
    clean_lang = payload.language.strip() if payload.language else None
    update_session_meta(session_id, subject=clean_subject, language=clean_lang)
    return get_session(session_id)


@app.delete("/api/sessions/{session_id}/messages")
def delete_session_messages(session_id: str):
    """Wipe all messages in a session and reset its conversation memory."""
    init_db()
    session = get_session(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail=f"Session '{session_id}' not found.")
    deleted = clear_session_messages(session_id)
    return {
        "cleared": True,
        "session_id": session_id,
        "messages_deleted": deleted,
    }


@app.get("/api/sessions/{session_id}/export")
def export_session(
    session_id: str,
    format: str = Query(..., description="Export format: md, txt, or pdf"),
):
    """Export a session brief as Markdown, plain text, or ReportLab PDF."""
    init_db()
    fmt = format.strip().lower()
    if fmt not in {"md", "txt", "pdf"}:
        raise HTTPException(
            status_code=400,
            detail="Invalid export format. Supported formats: md, txt, pdf.",
        )

    session = get_session_with_messages(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail=f"Session '{session_id}' not found.")

    if fmt == "md":
        content, media_type, filename = export_markdown(session)
    elif fmt == "txt":
        content, media_type, filename = export_text(session)
    else:
        content, media_type, filename = export_pdf(session)

    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.post("/api/chat")
def chat(payload: ChatRequest):
    """Analyze a document query strictly from workspace files, using cache + Eco mode to save credits."""
    session_id = payload.session_id.strip()
    message = payload.message.strip()
    language = payload.language.strip() or "English"
    clean_subject = normalize_subject(payload.subject)
    clean_mode = normalize_mode(payload.mode)
    eco_mode = bool(payload.eco_mode)

    if not session_id:
        raise HTTPException(status_code=400, detail="session_id cannot be empty.")
    if not message:
        raise HTTPException(status_code=400, detail="message cannot be empty.")

    init_db()
    ensure_session(session_id=session_id, subject=clean_subject, language=language)
    update_session_meta(session_id=session_id, subject=clean_subject, language=language)

    existing_session = get_session(session_id)
    is_first_question = count_session_messages(session_id) == 0 and (
        not existing_session or existing_session.get("title") in ("New Brief", "New Chat")
    )

    fingerprint = get_workspace_fingerprint(clean_subject)
    cache_key = _build_cache_key(clean_subject, message, language, clean_mode, eco_mode)
    cached_hit = None if fingerprint == "empty" else get_cached_answer(cache_key, fingerprint)

    if cached_hit is not None:
        answer = cached_hit["answer"]
        sources = cached_hit["sources"]
        cached = True
        saved_calls = 2 if is_first_question and eco_mode else 1
        stats = record_credit_event(cache_hit=True, eco_mode=eco_mode, saved_calls=saved_calls)
        hit_guardrail = False
    else:
        cached = False
        history = get_recent_messages(session_id, limit=2 if eco_mode else 6)
        chunks, best_similarity = retrieve_top_chunks(
            clean_subject,
            message,
            top_k=3 if eco_mode else 6,
            language=language,
            eco_mode=eco_mode,
        )
        hit_guardrail = not chunks or best_similarity < MIN_SIMILARITY
        if hit_guardrail:
            answer = OUTSIDE_MATERIAL_REPLY
            sources = []
            saved_calls = 1 + (1 if is_first_question and eco_mode else 0)
        else:
            answer, sources = generate_grounded_answer(
                message=message,
                chunks=chunks,
                history=history,
                language=language,
                mode=clean_mode,
                eco_mode=eco_mode,
            )
            set_cached_answer(cache_key, clean_subject, fingerprint, answer, sources)
            saved_calls = 1 if is_first_question and eco_mode else 0
        stats = record_credit_event(cache_hit=False, eco_mode=eco_mode, saved_calls=saved_calls)

    assistant_meta = {"mode": clean_mode, "eco_mode": eco_mode, "cached": cached}
    save_message(session_id, "user", message, meta={"mode": clean_mode})
    save_message(session_id, "assistant", answer, sources=sources, meta=assistant_meta)

    session_title = existing_session["title"] if existing_session else "New Brief"
    if is_first_question:
        session_title = (
            _fallback_title(message, mode=clean_mode)
            if (hit_guardrail or cached)
            else generate_session_title(message, mode=clean_mode, eco_mode=eco_mode)
        )
        update_session_title(session_id, session_title)

    return {
        "answer": answer,
        "sources": sources,
        "session_title": session_title,
        "mode": clean_mode,
        "eco_mode": eco_mode,
        "cached": cached,
        "stats": stats,
    }


@app.post("/api/voice/transcribe")
async def voice_transcribe(request: Request):
    """Transcribe a push-to-talk audio blob via Groq Whisper."""
    form = await request.form()
    audio_item = form.get("audio") or form.get("file")
    if not isinstance(audio_item, (UploadFile, StarletteUploadFile)):
        raise HTTPException(status_code=400, detail="An audio file field ('audio') is required.")

    language_val = form.get("language")
    language_hint = language_val if isinstance(language_val, str) else None

    audio_bytes = await audio_item.read()
    text = transcribe_audio_bytes(
        audio_bytes=audio_bytes,
        filename=audio_item.filename,
        content_type=audio_item.content_type,
        language_hint=language_hint,
    )
    return {"text": text}
