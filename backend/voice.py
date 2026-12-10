import os
from typing import Any

from dotenv import load_dotenv
from groq import Groq

load_dotenv()

try:
    import truststore

    truststore.inject_into_ssl()
except ImportError:
    pass

WHISPER_MODEL = "whisper-large-v3"
MAX_AUDIO_BYTES = 25 * 1024 * 1024
SUPPORTED_EXTENSIONS = {".flac", ".mp3", ".mp4", ".mpeg", ".mpga", ".m4a", ".ogg", ".wav", ".webm"}

LANGUAGE_HINT_MAP = {
    "english": "en",
    "en": "en",
    "en-in": "en",
    "hindi": "hi",
    "hi": "hi",
    "hi-in": "hi",
    "kannada": "kn",
    "kn": "kn",
    "kn-in": "kn",
    "marathi": "mr",
    "mr": "mr",
    "mr-in": "mr",
    "tamil": "ta",
    "ta": "ta",
    "ta-in": "ta",
    "telugu": "te",
    "te": "te",
    "te-in": "te",
}


class VoiceError(Exception):
    """Domain error for speech-to-text transcription failures."""

    def __init__(self, message: str, status_code: int = 500):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def resolve_whisper_language(language_hint: str | None) -> str | None:
    """Normalize a UI language or BCP-47 hint to an ISO-639-1 code for Whisper."""
    if not language_hint:
        return None
    normalized = language_hint.strip().lower()
    if not normalized or normalized == "auto-detect":
        return None
    if normalized in LANGUAGE_HINT_MAP:
        return LANGUAGE_HINT_MAP[normalized]
    base = normalized.split("-")[0]
    return LANGUAGE_HINT_MAP.get(base)


def _normalize_audio_filename(filename: str | None, content_type: str | None) -> str:
    clean = os.path.basename((filename or "").strip())
    if clean:
        _, ext = os.path.splitext(clean.lower())
        if ext in SUPPORTED_EXTENSIONS:
            return clean
    if content_type:
        ct = content_type.lower()
        if "wav" in ct:
            return "recording.wav"
        if "ogg" in ct:
            return "recording.ogg"
        if "mp4" in ct or "m4a" in ct:
            return "recording.m4a"
        if "mpeg" in ct or "mp3" in ct:
            return "recording.mp3"
    return "recording.webm"


def transcribe_audio_bytes(
    audio_bytes: bytes,
    filename: str | None = None,
    content_type: str | None = None,
    language_hint: str | None = None,
) -> str:
    """Transcribe a voice note using Groq Whisper (whisper-large-v3)."""
    if not audio_bytes:
        raise VoiceError("Audio recording is empty.", status_code=400)

    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise VoiceError("Audio file exceeds the 25 MB limit.", status_code=413)

    api_key = (os.getenv("GROQ_API_KEY") or "").strip()
    if not api_key or api_key == "your_groq_api_key_here":
        raise VoiceError(
            "GROQ_API_KEY is not configured. Add a valid key to backend/.env.",
            status_code=503,
        )

    safe_name = _normalize_audio_filename(filename, content_type)
    whisper_lang = resolve_whisper_language(language_hint)

    kwargs: dict[str, Any] = {
        "file": (safe_name, audio_bytes),
        "model": WHISPER_MODEL,
        "response_format": "json",
    }
    if whisper_lang:
        kwargs["language"] = whisper_lang

    try:
        client = Groq(api_key=api_key)
        transcription = client.audio.transcriptions.create(**kwargs)
        return (getattr(transcription, "text", None) or "").strip()
    except VoiceError:
        raise
    except Exception as exc:
        err_msg = str(exc).lower()
        if "429" in err_msg or "rate" in err_msg or "limit" in err_msg:
            raise VoiceError(
                "Groq Whisper rate limit reached. Please wait a moment and try again.",
                status_code=429,
            ) from exc
        if "401" in err_msg or "403" in err_msg or "api key" in err_msg or "invalid" in err_msg:
            raise VoiceError(
                "Groq API key was rejected. Check GROQ_API_KEY in backend/.env.",
                status_code=401,
            ) from exc
        if "timeout" in err_msg or "connection" in err_msg:
            raise VoiceError(
                "Could not reach Groq Whisper service. Check your network connection.",
                status_code=504,
            ) from exc
        raise VoiceError(f"Voice transcription failed: {exc}", status_code=502) from exc
