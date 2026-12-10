import hashlib
import os
import re
from collections import OrderedDict
from typing import Any

import chromadb
import google.generativeai as genai
from dotenv import load_dotenv

load_dotenv()

try:
    import truststore

    truststore.inject_into_ssl()
except ImportError:
    pass

_DEFAULT_DATA_DIR = (
    "/tmp/clauselens_data" if os.getenv("VERCEL") else os.path.dirname(__file__)
)
DATA_DIR = os.getenv("DATA_DIR", _DEFAULT_DATA_DIR)
CHROMA_DIR = os.getenv("CHROMA_DIR", os.path.join(DATA_DIR, "chroma_db"))
EMBEDDING_MODEL = os.getenv("GEMINI_EMBEDDING_MODEL", "models/text-embedding-004")
FALLBACK_EMBEDDING_MODEL = "models/gemini-embedding-001"
CHAT_MODEL = os.getenv("GEMINI_CHAT_MODEL", "gemini-1.5-flash")
ECO_CHAT_MODELS = (
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-1.5-flash",
    "gemini-flash-latest",
)
DEEP_CHAT_MODELS = (
    "gemini-1.5-flash",
    "gemini-flash-latest",
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
)
EMBED_BATCH_SIZE = 50
MIN_SIMILARITY = float(os.getenv("RAG_MIN_SIMILARITY", "0.30"))
OUTSIDE_MATERIAL_REPLY = (
    "This clause or topic is not covered in your uploaded documents. "
    "Please upload the relevant agreement, policy, or manual."
)

ANALYSIS_MODES: dict[str, dict[str, str]] = {
    "qa": {
        "label": "Clause Q&A",
        "instruction": (
            "Give a direct, crisp answer grounded only in the excerpts. "
            "Lead with the bottom-line answer, then cite exact figures, dates, or clause conditions."
        ),
    },
    "red_flags": {
        "label": "Red Flags",
        "instruction": (
            "Audit the excerpts for risks, penalties, auto-renewals, lock-ins, hidden fees, "
            "unilateral changes, or liability traps. Group findings by **High Risk**, **Watch**, "
            "and **Protective Clauses**."
        ),
    },
    "summary": {
        "label": "Plain Brief",
        "instruction": (
            "Translate the excerpts into plain, everyday language. Include **Overview**, "
            "**Key Numbers & Terms**, and **Who Owes What**."
        ),
    },
    "checklist": {
        "label": "Action Items",
        "instruction": (
            "Extract concrete obligations, notice deadlines, required documents, and next steps "
            "as Markdown checklist items (`- [ ] ...`) with owners or dates where present."
        ),
    },
}

SYSTEM_PROMPT = (
    "You are ClauseLens, an accurate, token-efficient document and policy analyst. "
    "Answer ONLY from the provided document excerpts. "
    "If the excerpts do not contain the answer, reply verbatim: "
    f"'{OUTSIDE_MATERIAL_REPLY}' "
    "Never invent clauses, legal rights, deadlines, fees, or policy rules. "
    "Keep responses concise and structured to save reading time and tokens. "
    "Cite claims inline as [Source: file_name, Page N]. "
    "Reply in the requested language while keeping exact legal/policy clause terms, figures, and dates accurate. "
    "Understand queries in English, Hindi, Kannada, Marathi, Tamil, Telugu, or Hinglish."
)


class RAGError(Exception):
    """Domain error for embedding or vector store failures."""

    def __init__(self, message: str, status_code: int = 500):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


_chroma_client: Any = None
_QUERY_EMBED_CACHE: OrderedDict[str, list[float]] = OrderedDict()
_MAX_EMBED_CACHE = 256


def get_chroma_client() -> Any:
    """Return a singleton persistent ChromaDB client."""
    global _chroma_client
    if _chroma_client is None:
        os.makedirs(CHROMA_DIR, exist_ok=True)
        _chroma_client = chromadb.PersistentClient(path=CHROMA_DIR)
    return _chroma_client


def normalize_subject(subject: str) -> str:
    """Clean and validate a workspace display name."""
    cleaned = re.sub(r"\s+", " ", (subject or "").strip())
    if not cleaned:
        raise RAGError("Workspace name is required.", status_code=400)
    if len(cleaned) > 80:
        raise RAGError("Workspace name must be 80 characters or fewer.", status_code=400)
    return cleaned


def normalize_mode(mode: str | None) -> str:
    clean = (mode or "qa").strip().lower()
    return clean if clean in ANALYSIS_MODES else "qa"


def subject_to_collection_name(subject: str) -> str:
    """Map an arbitrary workspace string to a valid ChromaDB collection name (3-63 chars)."""
    clean = normalize_subject(subject)
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", clean.lower()).strip("_-")
    if not slug:
        slug = "workspace"
    digest = hashlib.sha1(clean.lower().encode("utf-8")).hexdigest()[:10]
    prefix = slug[:36].strip("_-") or "ws"
    return f"cl_{prefix}_{digest}"


def get_subject_collection(subject: str, create: bool = True):
    """Get (or create) the ChromaDB collection dedicated to a workspace."""
    clean = normalize_subject(subject)
    col_name = subject_to_collection_name(clean)
    client = get_chroma_client()
    if create:
        return client.get_or_create_collection(
            name=col_name,
            metadata={"subject": clean, "hnsw:space": "cosine"},
        )
    try:
        return client.get_collection(name=col_name)
    except Exception:
        return None


def _configure_gemini() -> None:
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not api_key or api_key == "your_gemini_api_key_here":
        raise RAGError(
            "GEMINI_API_KEY is not configured. Add a valid key to backend/.env.",
            status_code=503,
        )
    genai.configure(api_key=api_key, transport="rest")


def _embed_batch(texts: list[str], task_type: str) -> list[list[float]]:
    """Embed a batch of strings with Gemini, falling back if a model alias is unavailable."""
    _configure_gemini()
    models_to_try = [EMBEDDING_MODEL]
    if FALLBACK_EMBEDDING_MODEL not in models_to_try:
        models_to_try.append(FALLBACK_EMBEDDING_MODEL)

    last_error: Exception | None = None
    for model_name in models_to_try:
        try:
            result = genai.embed_content(
                model=model_name,
                content=texts,
                task_type=task_type,
                request_options={"retry": None, "timeout": 30},
            )
            embeddings = result.get("embedding")
            if embeddings is None:
                raise RAGError("Gemini returned no embeddings.", status_code=502)
            if embeddings and isinstance(embeddings[0], (int, float)):
                return [embeddings]
            return embeddings
        except RAGError:
            raise
        except Exception as exc:
            last_error = exc
            err_msg = str(exc).lower()
            if "quota" in err_msg or "429" in err_msg or "rate" in err_msg:
                raise RAGError(
                    "Gemini API rate limit reached while generating embeddings. Please try again shortly.",
                    status_code=429,
                ) from exc
            if "api key" in err_msg or "401" in err_msg or "403" in err_msg or "permission" in err_msg:
                raise RAGError(
                    "Gemini API key was rejected. Check GEMINI_API_KEY in backend/.env.",
                    status_code=401,
                ) from exc
            if "not found" in err_msg or "404" in err_msg or "not supported" in err_msg:
                continue
            raise RAGError(f"Embedding request failed: {exc}", status_code=502) from exc

    raise RAGError(f"No supported Gemini embedding model worked: {last_error}", status_code=502)


def embed_documents(texts: list[str]) -> list[list[float]]:
    """Generate multilingual embeddings for document chunks."""
    if not texts:
        return []
    vectors: list[list[float]] = []
    for i in range(0, len(texts), EMBED_BATCH_SIZE):
        batch = texts[i : i + EMBED_BATCH_SIZE]
        vectors.extend(_embed_batch(batch, task_type="retrieval_document"))
    return vectors


def embed_query(text: str) -> list[float]:
    """Generate (or reuse cached) multilingual embedding for a search query."""
    cache_key = text.strip().lower()
    if cache_key in _QUERY_EMBED_CACHE:
        _QUERY_EMBED_CACHE.move_to_end(cache_key)
        return _QUERY_EMBED_CACHE[cache_key]

    vectors = _embed_batch([text], task_type="retrieval_query")
    vec = vectors[0]
    _QUERY_EMBED_CACHE[cache_key] = vec
    if len(_QUERY_EMBED_CACHE) > _MAX_EMBED_CACHE:
        _QUERY_EMBED_CACHE.popitem(last=False)
    return vec


def upsert_file_chunks(subject: str, file_name: str, chunks: list[dict[str, Any]]) -> int:
    """Replace any previous chunks for file_name and store new embedded chunks."""
    if not chunks:
        return 0

    clean_subject = normalize_subject(subject)
    texts = [c["text"] for c in chunks]
    embeddings = embed_documents(texts)

    collection = get_subject_collection(clean_subject, create=True)
    existing = collection.get(where={"file_name": file_name}, include=[])
    existing_ids = existing.get("ids") or []
    if existing_ids:
        collection.delete(ids=existing_ids)

    ids = [
        f"{hashlib.sha1(file_name.encode('utf-8')).hexdigest()[:12]}_p{c['page_number']}_c{idx}"
        for idx, c in enumerate(chunks)
    ]
    metadatas = [
        {
            "subject": clean_subject,
            "file_name": file_name,
            "page_number": int(c["page_number"]),
        }
        for c in chunks
    ]

    collection.add(
        ids=ids,
        documents=texts,
        embeddings=embeddings,
        metadatas=metadatas,
    )
    return len(chunks)


def list_documents(subject: str) -> list[dict[str, Any]]:
    """List unique indexed files for a workspace with chunk and page counts."""
    collection = get_subject_collection(subject, create=False)
    if collection is None:
        return []

    data = collection.get(include=["metadatas"])
    metadatas = data.get("metadatas") or []

    by_file: dict[str, dict[str, Any]] = {}
    for meta in metadatas:
        if not meta:
            continue
        fname = meta.get("file_name")
        if not fname:
            continue
        entry = by_file.setdefault(
            fname,
            {"file_name": fname, "subject": meta.get("subject", subject), "chunks_count": 0, "pages": set()},
        )
        entry["chunks_count"] += 1
        if meta.get("page_number") is not None:
            entry["pages"].add(int(meta["page_number"]))

    results = []
    for entry in sorted(by_file.values(), key=lambda x: x["file_name"].lower()):
        results.append(
            {
                "file_name": entry["file_name"],
                "subject": entry["subject"],
                "chunks_count": entry["chunks_count"],
                "pages_count": len(entry["pages"]),
            }
        )
    return results


def get_workspace_fingerprint(subject: str) -> str:
    """Compute a stable fingerprint of the workspace's indexed files and chunk counts."""
    docs = list_documents(subject)
    if not docs:
        return "empty"
    parts = [f"{d['file_name']}:{d['chunks_count']}:{d['pages_count']}" for d in docs]
    return hashlib.sha1("|".join(parts).encode("utf-8")).hexdigest()[:16]


def delete_document(subject: str, file_name: str) -> int:
    """Remove all chunks for file_name from the workspace collection."""
    clean_file = (file_name or "").strip()
    if not clean_file:
        raise RAGError("file_name is required.", status_code=400)

    collection = get_subject_collection(subject, create=False)
    if collection is None:
        raise RAGError(f"No documents found for workspace '{subject}'.", status_code=404)

    existing = collection.get(where={"file_name": clean_file}, include=[])
    matched_ids = existing.get("ids") or []
    if not matched_ids:
        raise RAGError(
            f"Document '{clean_file}' was not found in workspace '{subject}'.",
            status_code=404,
        )

    collection.delete(ids=matched_ids)
    return len(matched_ids)


def list_subjects() -> list[str]:
    """Return persisted workspaces, always ensuring 'Contracts' is available."""
    client = get_chroma_client()
    subjects = {"Contracts"}
    for col in client.list_collections():
        if isinstance(col, str):
            col_obj = client.get_collection(name=col)
            meta = getattr(col_obj, "metadata", None) or {}
        else:
            meta = getattr(col, "metadata", None) or {}
        sub = meta.get("subject")
        if sub:
            subjects.add(sub)
    return sorted(subjects, key=lambda s: (s != "Contracts", s.lower()))


def _needs_english_translation(query: str, language: str = "English", eco_mode: bool = True) -> bool:
    """Only spend a translation LLM call when query contains non-ASCII script."""
    if any(ord(ch) > 127 for ch in query):
        return True
    if eco_mode:
        return False
    clean_lang = (language or "English").strip().lower()
    return clean_lang not in ("", "english")


def _generate_with_fallback(
    prompt: str,
    system_instruction: str | None = None,
    eco_mode: bool = True,
    max_output_tokens: int | None = None,
) -> str:
    """Call Gemini Flash/Lite with credit-aware token limits and model fallback."""
    _configure_gemini()
    preferred_list = ECO_CHAT_MODELS if eco_mode else DEEP_CHAT_MODELS
    candidates: list[str] = []
    if CHAT_MODEL and not eco_mode:
        candidates.append(CHAT_MODEL)
    for m in preferred_list:
        if m not in candidates:
            candidates.append(m)
    if CHAT_MODEL and CHAT_MODEL not in candidates:
        candidates.append(CHAT_MODEL)

    last_exc: Exception | None = None
    for model_name in candidates:
        try:
            kwargs: dict[str, Any] = {"model_name": model_name}
            if system_instruction:
                kwargs["system_instruction"] = system_instruction
            model = genai.GenerativeModel(**kwargs)

            gen_kwargs: dict[str, Any] = {
                "request_options": {"retry": None, "timeout": 30},
            }
            if max_output_tokens is not None:
                gen_kwargs["generation_config"] = genai.types.GenerationConfig(
                    max_output_tokens=max_output_tokens,
                    temperature=0.2,
                )

            response = model.generate_content(prompt, **gen_kwargs)
            text = (getattr(response, "text", None) or "").strip()
            if not text:
                raise RAGError(
                    "Gemini returned an empty response. Please rephrase your question and try again.",
                    status_code=502,
                )
            return text
        except RAGError:
            raise
        except Exception as exc:
            last_exc = exc
            err_msg = str(exc).lower()
            if (
                "404" in err_msg
                or "not found" in err_msg
                or "not supported" in err_msg
                or "no longer available" in err_msg
                or "503" in err_msg
                or "serviceunavailable" in err_msg
            ):
                continue
            raise _map_gemini_chat_error(exc) from exc

    raise _map_gemini_chat_error(last_exc or Exception("All Gemini chat models unavailable."))


def _translate_query_to_english(query: str) -> str | None:
    """Translate a non-ASCII query into concise English search keywords."""
    try:
        prompt = (
            "Rewrite this question into concise English search keywords for legal/policy documents. "
            "Return ONLY the keywords.\n\n"
            f"Question: {query.strip()[:400]}"
        )
        translated = _generate_with_fallback(prompt, eco_mode=True, max_output_tokens=64)
        if not translated or translated.lower() == query.strip().lower():
            return None
        return translated
    except Exception:
        return None


def _query_collection(collection: Any, query_text: str, n_results: int) -> list[dict[str, Any]]:
    query_vec = embed_query(query_text)
    res = collection.query(
        query_embeddings=[query_vec],
        n_results=n_results,
        include=["documents", "metadatas", "distances"],
    )
    docs = (res.get("documents") or [[]])[0]
    metas = (res.get("metadatas") or [[]])[0]
    dists = (res.get("distances") or [[]])[0]

    hits: list[dict[str, Any]] = []
    for text, meta, dist in zip(docs, metas, dists):
        similarity = max(0.0, 1.0 - float(dist)) if dist is not None else 0.0
        hits.append(
            {
                "text": text,
                "file_name": (meta or {}).get("file_name", "Unknown"),
                "page_number": int((meta or {}).get("page_number", 1)),
                "similarity": similarity,
            }
        )
    return hits


def retrieve_top_chunks(
    subject: str,
    query: str,
    top_k: int = 3,
    language: str = "English",
    eco_mode: bool = True,
) -> tuple[list[dict[str, Any]], float]:
    """Embed query and fetch top-k document chunks."""
    clean_subject = normalize_subject(subject)
    collection = get_subject_collection(clean_subject, create=False)
    if collection is None or collection.count() == 0:
        return [], 0.0

    n_results = min(top_k, collection.count())
    queries = [query]
    if _needs_english_translation(query, language, eco_mode=eco_mode):
        translated = _translate_query_to_english(query)
        if translated:
            queries.append(translated)

    merged: dict[tuple[str, int, str], dict[str, Any]] = {}
    for q_text in queries:
        for hit in _query_collection(collection, q_text, n_results):
            key = (hit["file_name"], hit["page_number"], hit["text"])
            prev = merged.get(key)
            if prev is None or hit["similarity"] > prev["similarity"]:
                merged[key] = hit

    ranked = sorted(merged.values(), key=lambda c: c["similarity"], reverse=True)[:top_k]
    best_similarity = ranked[0]["similarity"] if ranked else 0.0
    return ranked, best_similarity


def _map_gemini_chat_error(exc: Exception) -> RAGError:
    err_msg = str(exc).lower()
    if "quota" in err_msg or "429" in err_msg or "rate" in err_msg or "resourceexhausted" in err_msg:
        return RAGError(
            "Gemini API rate limit reached. Please wait a few seconds and try again.",
            status_code=429,
        )
    if "api key" in err_msg or "401" in err_msg or "403" in err_msg or "permission" in err_msg:
        return RAGError(
            "Gemini API key is invalid or unauthorized. Check GEMINI_API_KEY in backend/.env.",
            status_code=401,
        )
    if "timeout" in err_msg or "deadline" in err_msg or "connection" in err_msg:
        return RAGError(
            "Could not reach Gemini API in time. Please check your network and retry.",
            status_code=504,
        )
    return RAGError(f"AI generation failed: {exc}", status_code=502)


def _deduplicate_sources(chunks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    seen: set[tuple[str, int]] = set()
    sources: list[dict[str, Any]] = []
    for chunk in chunks:
        key = (chunk["file_name"], int(chunk["page_number"]))
        if key not in seen:
            seen.add(key)
            sources.append({"file": chunk["file_name"], "page": int(chunk["page_number"])})
    return sources


def generate_grounded_answer(
    message: str,
    chunks: list[dict[str, Any]],
    history: list[dict[str, Any]],
    language: str = "English",
    mode: str = "qa",
    eco_mode: bool = True,
) -> tuple[str, list[dict[str, Any]]]:
    """Generate a grounded, credit-aware brief using Gemini Flash/Lite."""
    _configure_gemini()

    clean_mode = normalize_mode(mode)
    mode_cfg = ANALYSIS_MODES[clean_mode]

    context_blocks = [
        f"[Source: {c['file_name']}, Page {c['page_number']}]\n{c['text']}"
        for c in chunks
    ]
    context_text = "\n\n---\n\n".join(context_blocks)

    history_limit = 2 if eco_mode else 6
    history_lines: list[str] = []
    for msg in history[-history_limit:]:
        role_label = "User" if msg["role"] == "user" else "ClauseLens"
        content_preview = msg["content"][:400] if eco_mode else msg["content"]
        history_lines.append(f"{role_label}: {content_preview}")
    history_text = "\n".join(history_lines) if history_lines else "None"

    clean_language = (language or "English").strip() or "English"
    lang_instruction = (
        "Auto-detect the user's question language and reply in that same language"
        if clean_language.lower() == "auto-detect"
        else f"Reply in {clean_language}"
    )

    budget_hint = (
        "Be concise (under 220 words unless a list demands more) to minimize token usage."
        if eco_mode
        else "Provide a thorough, structured breakdown."
    )

    user_prompt = (
        f"Mode: {mode_cfg['label']} — {mode_cfg['instruction']}\n"
        f"Language: {lang_instruction}. {budget_hint}\n\n"
        f"Recent context:\n{history_text}\n\n"
        f"Document excerpts:\n{context_text}\n\n"
        f"Request:\n{message}"
    )

    answer = _generate_with_fallback(
        user_prompt,
        system_instruction=SYSTEM_PROMPT,
        eco_mode=eco_mode,
        max_output_tokens=550 if eco_mode else 1100,
    )

    if OUTSIDE_MATERIAL_REPLY.lower() in answer.lower() and len(answer) < 200:
        return OUTSIDE_MATERIAL_REPLY, []

    return answer, _deduplicate_sources(chunks)


def _fallback_title(question: str, mode: str = "qa") -> str:
    """Build a crisp <= 6 word title locally with zero extra LLM API calls."""
    cleaned = re.sub(r"[^\w\s'-]+", " ", (question or "").strip())
    words = [w for w in cleaned.split() if len(w) > 1][:5]
    if not words:
        return ANALYSIS_MODES.get(mode, ANALYSIS_MODES["qa"])["label"]
    title = " ".join(words)
    return title[:1].upper() + title[1:]


def generate_session_title(question: str, mode: str = "qa", eco_mode: bool = True) -> str:
    """Create a short thread title; in Eco Mode skips the extra LLM call to save credits."""
    fallback = _fallback_title(question, mode=mode)
    if eco_mode:
        return fallback
    try:
        prompt = (
            "Summarize this document review question into a 3 to 5 word title. "
            "Return ONLY the title text.\n\n"
            f"Question: {question.strip()[:300]}"
        )
        raw = _generate_with_fallback(prompt, eco_mode=True, max_output_tokens=24)
        cleaned = re.sub(r'^["\'\s#*`-]+|["\'\s.!?:;]+$', "", raw)
        words = cleaned.split()[:5]
        return " ".join(words) if words else fallback
    except Exception:
        return fallback
