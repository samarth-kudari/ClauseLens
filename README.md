# ClauseLens

**ClauseLens** is a credit-efficient, multilingual, voice-enabled AI document analyst for contracts, leases, HR policies, insurance documents, and SOPs—built on the core StudySathi stack (FastAPI, PyMuPDF, ChromaDB, Gemini, Groq Whisper, SQLite, ReportLab, React + Tailwind v4).

## What Makes ClauseLens Different

1. **Different Purpose — Legal, Policy & SOP Analyst:**
   - Organizes files into **Workspaces** (`Contracts`, `HR & Policies`, `Insurance`, or custom workspaces).
   - Supports **PDF, Markdown (`.md`), and Plain Text (`.txt`)** documents with page-level citations.
   - Four specialized analysis lenses: **Clause Q&A**, **Red Flags**, **Plain Brief**, and **Action Items**.
2. **Credit-Saving Engine (Eco Saver + Zero-Credit Cache):**
   - **SQLite Query Cache:** Repeated queries against unchanged workspace files return immediately with **0 Gemini API calls**.
   - **Query Embedding Cache:** In-memory LRU cache avoids re-embedding identical queries.
   - **Eco Mode (Default):** Uses top-3 chunks, concise output token limits (`max_output_tokens=550`), flash-lite-first model fallback, and local heuristic thread titles (saving an extra LLM call per new thread).
3. **Different UI — Split-Pane Workbench:**
   - Warm Paper & Emerald editorial theme (light & dark via `color-scheme` + `light-dark()`).
   - Persistent **Document Vault & Briefs Dock** on desktop (native `<dialog>` drawer on mobile) with inline drag-and-drop uploading, workspace switcher pills, and live Credit-Saver telemetry.
   - Structured **Analyst Brief Cards** instead of chat bubbles, with Lens strips, Copy Brief, Listen TTS playback, and `.md`/`.txt`/`.pdf` exports.

## Quick Start

### 1. Backend
```powershell
cd backend
cp .env.example .env   # Add GEMINI_API_KEY and optional GROQ_API_KEY
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload
```

### 2. Frontend
```powershell
cd frontend
npm install
npm run dev
```

### 3. Verify Offline E2E Tests
```powershell
cd backend
python test_e2e.py --mock
```
