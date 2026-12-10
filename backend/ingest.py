import os
import re
from typing import Any

import fitz  # PyMuPDF
from fastapi import UploadFile

from db import invalidate_subject_cache
from rag import RAGError, normalize_subject, upsert_file_chunks

MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024  # 20 MB per file
CHUNK_SIZE = 800
CHUNK_OVERLAP = 150


def chunk_page_text(text: str, chunk_size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP) -> list[str]:
    """Split a single page's text into overlapping chunks without crossing page boundaries."""
    normalized = re.sub(r"[ \t]+", " ", text)
    normalized = re.sub(r"\n{3,}", "\n\n", normalized).strip()
    if not normalized:
        return []

    if len(normalized) <= chunk_size:
        return [normalized]

    chunks: list[str] = []
    start = 0
    text_len = len(normalized)

    while start < text_len:
        end = min(start + chunk_size, text_len)
        if end < text_len:
            split_at = -1
            for sep in ("\n\n", "\n", ". ", " "):
                pos = normalized.rfind(sep, start + chunk_size // 2, end)
                if pos != -1:
                    split_at = pos + len(sep)
                    break
            if split_at > start:
                end = split_at

        piece = normalized[start:end].strip()
        if piece:
            chunks.append(piece)

        if end >= text_len:
            break

        next_start = max(end - overlap, start + 1)
        start = next_start

    return chunks


def _validate_document_upload(upload: UploadFile, raw_bytes: bytes) -> tuple[str, str]:
    """Validate filename, extension (.pdf, .txt, .md), size limit, and PDF signature."""
    filename = os.path.basename((upload.filename or "").strip())
    if not filename:
        raise RAGError("Uploaded file is missing a filename.", status_code=400)

    lower_name = filename.lower()
    if lower_name.endswith(".pdf"):
        kind = "pdf"
    elif lower_name.endswith(".txt") or lower_name.endswith(".md"):
        kind = "text"
    else:
        raise RAGError(
            f"Unsupported file '{filename}'. Upload PDF (.pdf), Markdown (.md), or Text (.txt) files.",
            status_code=400,
        )

    if len(raw_bytes) == 0:
        raise RAGError(f"File '{filename}' is empty.", status_code=400)

    if len(raw_bytes) > MAX_FILE_SIZE_BYTES:
        size_mb = len(raw_bytes) / (1024 * 1024)
        raise RAGError(
            f"File '{filename}' ({size_mb:.1f} MB) exceeds the 20 MB maximum size limit.",
            status_code=413,
        )

    if kind == "pdf":
        allowed_mimes = {"application/pdf", "application/x-pdf", "application/octet-stream", ""}
        content_type = (upload.content_type or "").lower().split(";")[0].strip()
        if content_type not in allowed_mimes:
            raise RAGError(
                f"Invalid content type '{content_type}' for '{filename}'. Only PDF, TXT, or MD files are allowed.",
                status_code=400,
            )
        if not raw_bytes.lstrip().startswith(b"%PDF"):
            raise RAGError(
                f"File '{filename}' is not a valid PDF document.",
                status_code=400,
            )

    return filename, kind


def extract_pdf_chunks(raw_bytes: bytes, file_name: str) -> tuple[list[dict[str, Any]], int]:
    """Extract text page-by-page using PyMuPDF and return chunks + total page count."""
    try:
        doc = fitz.open(stream=raw_bytes, filetype="pdf")
    except Exception as exc:
        raise RAGError(f"Could not read PDF '{file_name}': {exc}", status_code=400) from exc

    try:
        pages_total = len(doc)
        if pages_total == 0:
            return [], 0

        chunks: list[dict[str, Any]] = []
        for page_idx in range(pages_total):
            page = doc[page_idx]
            page_text = page.get_text("text") or ""
            for piece in chunk_page_text(page_text):
                chunks.append(
                    {
                        "page_number": page_idx + 1,
                        "text": piece,
                    }
                )
        return chunks, pages_total
    finally:
        doc.close()


def extract_text_chunks(raw_bytes: bytes) -> tuple[list[dict[str, Any]], int]:
    """Decode UTF-8/Latin-1 text documents into single-page chunks."""
    try:
        text = raw_bytes.decode("utf-8")
    except UnicodeDecodeError:
        text = raw_bytes.decode("latin-1", errors="ignore")

    pieces = chunk_page_text(text)
    chunks = [{"page_number": 1, "text": piece} for piece in pieces]
    return chunks, 1 if chunks else 0


async def process_pdf_uploads(files: list[UploadFile], subject: str) -> dict[str, Any]:
    """Validate, extract, chunk, embed, and store uploaded documents for a workspace."""
    clean_subject = normalize_subject(subject)
    if not files:
        raise RAGError("Please select at least one document to upload.", status_code=400)

    validated_files: list[tuple[str, str, bytes]] = []
    for upload in files:
        raw_bytes = await upload.read()
        filename, kind = _validate_document_upload(upload, raw_bytes)
        validated_files.append((filename, kind, raw_bytes))

    files_processed = 0
    chunks_indexed = 0
    pages_total = 0
    warnings: list[str] = []

    for filename, kind, raw_bytes in validated_files:
        if kind == "pdf":
            chunks, file_pages = extract_pdf_chunks(raw_bytes, filename)
        else:
            chunks, file_pages = extract_text_chunks(raw_bytes)
        pages_total += file_pages

        if not chunks:
            warnings.append(
                f"'{filename}' has no extractable text (it may be a scanned/image-only PDF) and was skipped."
            )
            continue

        indexed = upsert_file_chunks(clean_subject, filename, chunks)
        chunks_indexed += indexed
        files_processed += 1

    if files_processed > 0:
        invalidate_subject_cache(clean_subject)

    response: dict[str, Any] = {
        "subject": clean_subject,
        "files_processed": files_processed,
        "chunks_indexed": chunks_indexed,
        "pages_total": pages_total,
    }
    if warnings:
        response["warnings"] = warnings
        response["warning"] = " ".join(warnings)
    return response
