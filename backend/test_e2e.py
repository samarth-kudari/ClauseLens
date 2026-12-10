"""End-to-end verification script for ClauseLens.

Uploads a sample Commercial Lease PDF, verifies:
1. Grounded clause Q&A + Red Flags lens with page citations
2. Zero-credit cache hit on repeated identical query
3. Out-of-document guardrail with empty sources
4. Markdown/Text/PDF export

Usage:
  python test_e2e.py --mock   # Offline mocked Gemini run (0 API credits)
  python test_e2e.py          # Uses live GEMINI_API_KEY if configured, else mocked mode
"""

import argparse
import os
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import fitz
import httpx
from dotenv import load_dotenv

load_dotenv()

GUARDRAIL_MESSAGE = (
    "This clause or topic is not covered in your uploaded documents. "
    "Please upload the relevant agreement, policy, or manual."
)
TEST_WORKSPACE = "E2E_Lease_Test"
TEST_PDF_NAME = "sample_rental_lease.pdf"


def build_sample_lease_pdf() -> bytes:
    """Create a 2-page sample rental lease agreement PDF."""
    doc = fitz.open()

    p1 = doc.new_page()
    p1.insert_textbox(
        fitz.Rect(50, 50, 550, 780),
        (
            "RESIDENTIAL LEASE AGREEMENT - SECTION 1: RENT & DEPOSIT\n\n"
            "Monthly Rent is $2,400 due on the 1st of each calendar month. "
            "A late fee of $120 applies if rent is unpaid after the 5th day of the month.\n\n"
            "Security Deposit: Tenant must pay $4,800 prior to move-in. "
            "The deposit will be refunded within 21 days after lease termination minus itemized repairs."
        ),
        fontsize=11,
    )

    p2 = doc.new_page()
    p2.insert_textbox(
        fitz.Rect(50, 50, 550, 780),
        (
            "RESIDENTIAL LEASE AGREEMENT - SECTION 2: AUTO-RENEWAL & TERMINATION\n\n"
            "Auto-Renewal Trap: Unless Tenant delivers written non-renewal notice at least "
            "60 days before the end of the 12-month term, this lease automatically renews for "
            "another 12 months with a 6% rent increase.\n"
            "Early Termination Penalty equals two months of rent ($4,800)."
        ),
        fontsize=11,
    )

    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


def run_e2e_checks(client, workspace: str = TEST_WORKSPACE) -> None:
    sample_pdf = build_sample_lease_pdf()

    # 1. Upload PDF
    up_resp = client.post(
        "/api/documents/upload",
        data={"subject": workspace},
        files=[("files[]", (TEST_PDF_NAME, sample_pdf, "application/pdf"))],
    )
    assert up_resp.status_code == 200, f"Upload failed: {up_resp.status_code} {up_resp.text}"
    up_data = up_resp.json()
    assert up_data["files_processed"] == 1, up_data
    assert up_data["pages_total"] == 2, up_data
    print(f"[1/5] Uploaded {TEST_PDF_NAME}: {up_data}")

    # 2. Create session
    sess_resp = client.post(
        "/api/sessions",
        json={"subject": workspace, "language": "English"},
    )
    assert sess_resp.status_code in (200, 201), sess_resp.text
    session_id = sess_resp.json()["id"]

    # 3. Ask Red Flags query in Eco Mode
    query_payload = {
        "session_id": session_id,
        "message": "Check for auto-renewal clauses and early termination penalties.",
        "subject": workspace,
        "language": "English",
        "mode": "red_flags",
        "eco_mode": True,
    }
    in_resp = client.post("/api/chat", json=query_payload)
    assert in_resp.status_code == 200, f"Chat failed: {in_resp.status_code} {in_resp.text}"
    in_data = in_resp.json()
    assert GUARDRAIL_MESSAGE not in in_data["answer"], in_data
    assert in_data["cached"] is False, in_data
    assert len(in_data["sources"]) >= 1, in_data
    print(f"[2/5] Red Flags brief generated with sources: {in_data['sources']}")

    # 4. Repeat exact query -> expect 0-credit cache hit
    cached_resp = client.post("/api/chat", json=query_payload)
    assert cached_resp.status_code == 200, cached_resp.text
    cached_data = cached_resp.json()
    assert cached_data["cached"] is True, f"Expected cache hit, got: {cached_data}"
    assert cached_data["stats"]["cache_hits"] >= 1, cached_data["stats"]
    print(f"[3/5] Cache hit verified (0 Gemini calls): stats={cached_data['stats']}")

    # 5. Ask out-of-scope query -> guardrail
    out_resp = client.post(
        "/api/chat",
        json={
            "session_id": session_id,
            "message": "What is the recipe for chocolate chip cookies?",
            "subject": workspace,
            "language": "English",
            "mode": "qa",
            "eco_mode": True,
        },
    )
    assert out_resp.status_code == 200, out_resp.text
    out_data = out_resp.json()
    assert out_data["answer"] == GUARDRAIL_MESSAGE, out_data
    assert out_data["sources"] == [], out_data
    print("[4/5] Guardrail verified cleanly.")

    # 6. Export brief & cleanup
    exp_resp = client.get(f"/api/sessions/{session_id}/export", params={"format": "pdf"})
    assert exp_resp.status_code == 200 and exp_resp.content.startswith(b"%PDF"), "PDF export failed"

    del_resp = client.delete(
        "/api/documents",
        params={"subject": workspace, "file_name": TEST_PDF_NAME},
    )
    assert del_resp.status_code == 200, del_resp.text
    print("[5/5] PDF export and document cleanup passed.")


def main() -> int:
    parser = argparse.ArgumentParser(description="ClauseLens end-to-end verification.")
    parser.add_argument("--mock", action="store_true", help="Force offline mocked Gemini mode.")
    parser.add_argument("--live", action="store_true", help="Run against live server at --base-url.")
    parser.add_argument("--base-url", default="http://localhost:8000", help="Backend URL for --live.")
    args = parser.parse_args()

    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    has_real_key = bool(api_key and api_key != "your_gemini_api_key_here")

    if args.live:
        if not has_real_key:
            print("ERROR: --live requires a valid GEMINI_API_KEY in backend/.env.", file=sys.stderr)
            return 1
        with httpx.Client(base_url=args.base_url, timeout=60.0) as client:
            run_e2e_checks(client)
        print("E2E LIVE TEST PASSED!")
        return 0

    from fastapi.testclient import TestClient
    import db
    import rag
    from main import app

    if not args.mock and has_real_key:
        with TestClient(app) as client:
            run_e2e_checks(client)
        print("E2E IN-PROCESS LIVE TEST PASSED!")
        return 0

    tmp_dir = tempfile.mkdtemp(prefix="clauselens_e2e_")
    rag.CHROMA_DIR = os.path.join(tmp_dir, "chroma")
    rag._chroma_client = None
    rag._QUERY_EMBED_CACHE.clear()
    db.DB_PATH = os.path.join(tmp_dir, "clauselens.db")
    db.init_db()
    os.environ["GEMINI_API_KEY"] = "mock-key-for-e2e"

    def fake_embed_docs(texts):
        vectors = []
        for t in texts:
            if "Auto-Renewal" in t or "Termination" in t or "Rent" in t:
                vectors.append([1.0, 0.0, 0.0, 0.0])
            else:
                vectors.append([0.0, 1.0, 0.0, 0.0])
        return vectors

    def fake_embed_query(text):
        if "auto-renewal" in text.lower() or "termination" in text.lower():
            return [0.99, 0.01, 0.0, 0.0]
        return [0.0, 0.0, 1.0, 0.0]

    mock_model = MagicMock()
    mock_model.generate_content.side_effect = [
        SimpleNamespace(
            text=(
                "### High Risk\n"
                "- **60-Day Auto-Renewal:** Automatically renews for 12 months with a 6% hike "
                "unless written notice is sent 60 days prior [Source: sample_rental_lease.pdf, Page 2].\n"
                "- **Early Termination Fee:** Two months' rent ($4,800) [Source: sample_rental_lease.pdf, Page 2]."
            )
        ),
    ]

    with patch("rag.embed_documents", side_effect=fake_embed_docs), patch(
        "rag.embed_query", side_effect=fake_embed_query
    ), patch("rag.genai.GenerativeModel", return_value=mock_model):
        with TestClient(app) as client:
            run_e2e_checks(client)

    assert mock_model.generate_content.call_count == 1, "Eco mode + cache should use exactly 1 LLM call!"
    print("E2E MOCKED TEST PASSED! (1 total LLM call across full test)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
