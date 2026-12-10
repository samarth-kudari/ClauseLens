import io
import os
import re
from datetime import datetime, timezone
from typing import Any
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, Preformatted, SimpleDocTemplate, Spacer

FONTS_DIR = os.path.join(os.path.dirname(__file__), "fonts")

_FONT_FILES = {
    "NotoSans": "NotoSans-Regular.ttf",
    "NotoSansBold": "NotoSans-Bold.ttf",
    "NotoDevanagari": "NotoSansDevanagari-Regular.ttf",
    "NotoKannada": "NotoSansKannada-Regular.ttf",
    "NotoTamil": "NotoSansTamil-Regular.ttf",
    "NotoTelugu": "NotoSansTelugu-Regular.ttf",
}

_REGISTERED_FONTS: set[str] = set()
_FONTS_INITIALIZED = False


def _ensure_pdf_fonts() -> tuple[str, str]:
    """Register bundled Noto Sans Latin + Indic fonts and return (base_font, bold_font)."""
    global _FONTS_INITIALIZED
    if not _FONTS_INITIALIZED:
        for font_name, filename in _FONT_FILES.items():
            font_path = os.path.join(FONTS_DIR, filename)
            if os.path.isfile(font_path):
                try:
                    pdfmetrics.registerFont(TTFont(font_name, font_path))
                    _REGISTERED_FONTS.add(font_name)
                except Exception:
                    pass
        _FONTS_INITIALIZED = True

    base_font = "NotoSans" if "NotoSans" in _REGISTERED_FONTS else "Helvetica"
    bold_font = "NotoSansBold" if "NotoSansBold" in _REGISTERED_FONTS else "Helvetica-Bold"
    return base_font, bold_font


_INDIC_RUN_RE = re.compile(
    r"([\u0900-\u097F]+|[\u0C80-\u0CFF]+|[\u0B80-\u0BFF]+|[\u0C00-\u0C7F]+)"
)


def _apply_indic_fonts(escaped_xml: str) -> str:
    """Wrap Devanagari, Kannada, Tamil, and Telugu runs in their bundled Noto Sans font tags."""

    def _replace(match: re.Match) -> str:
        run = match.group(0)
        code = ord(run[0])
        if 0x0900 <= code <= 0x097F and "NotoDevanagari" in _REGISTERED_FONTS:
            return f'<font name="NotoDevanagari">{run}</font>'
        if 0x0C80 <= code <= 0x0CFF and "NotoKannada" in _REGISTERED_FONTS:
            return f'<font name="NotoKannada">{run}</font>'
        if 0x0B80 <= code <= 0x0BFF and "NotoTamil" in _REGISTERED_FONTS:
            return f'<font name="NotoTamil">{run}</font>'
        if 0x0C00 <= code <= 0x0C7F and "NotoTelugu" in _REGISTERED_FONTS:
            return f'<font name="NotoTelugu">{run}</font>'
        return run

    return _INDIC_RUN_RE.sub(_replace, escaped_xml)


def _format_date(raw_ts: str | None) -> str:
    if not raw_ts:
        return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    return raw_ts.replace("T", " ").rstrip("Z")


def _slugify_filename(title: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", (title or "clauselens").lower()).strip("-")
    return slug[:48] or "clauselens-brief"


def _group_qa_blocks(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Pair sequential user/assistant messages into review blocks for clean export."""
    blocks: list[dict[str, Any]] = []
    current: dict[str, Any] | None = None

    for msg in messages:
        role = msg.get("role")
        if role == "user":
            if current is not None:
                blocks.append(current)
            current = {"question": msg.get("content", ""), "answer": "", "sources": []}
        elif role == "assistant":
            if current is None:
                current = {"question": "(Continued)", "answer": "", "sources": []}
            current["answer"] = (
                f"{current['answer']}\n\n{msg.get('content', '')}".strip()
                if current["answer"]
                else msg.get("content", "")
            )
            if msg.get("sources"):
                current["sources"].extend(msg["sources"])
            blocks.append(current)
            current = None

    if current is not None:
        blocks.append(current)
    return blocks


def _format_sources_line(sources: list[dict[str, Any]]) -> str:
    if not sources:
        return ""
    seen: set[tuple[str, int]] = set()
    parts: list[str] = []
    for src in sources:
        file_name = src.get("file", "Document")
        page = int(src.get("page", 1))
        key = (file_name, page)
        if key not in seen:
            seen.add(key)
            parts.append(f"{file_name} (Page {page})")
    return ", ".join(parts)


def export_markdown(session: dict[str, Any]) -> tuple[bytes, str, str]:
    """Export dossier review brief as Markdown."""
    title = session.get("title") or "ClauseLens Brief"
    workspace = session.get("subject") or "Contracts"
    date_str = _format_date(session.get("created_at"))
    blocks = _group_qa_blocks(session.get("messages") or [])

    lines = [
        f"# {title}",
        "",
        f"- **Workspace:** {workspace}",
        f"- **Date:** {date_str}",
        "",
        "---",
        "",
    ]

    if not blocks:
        lines.append("_No review entries in this brief yet._")
    else:
        for idx, block in enumerate(blocks, start=1):
            lines.append(f"## {idx}. {block['question']}")
            lines.append("")
            if block["answer"]:
                lines.append(block["answer"])
                lines.append("")
            sources_str = _format_sources_line(block["sources"])
            if sources_str:
                lines.append(f"**Citations:** {sources_str}")
                lines.append("")
            lines.append("---")
            lines.append("")

    filename = f"{_slugify_filename(title)}.md"
    return "\n".join(lines).encode("utf-8"), "text/markdown; charset=utf-8", filename


def export_text(session: dict[str, Any]) -> tuple[bytes, str, str]:
    """Export dossier review brief as compact plain text."""
    title = session.get("title") or "ClauseLens Brief"
    workspace = session.get("subject") or "Contracts"
    date_str = _format_date(session.get("created_at"))
    blocks = _group_qa_blocks(session.get("messages") or [])

    lines = [
        f"{title} | Workspace: {workspace} | Date: {date_str}",
        "=" * 60,
    ]

    if not blocks:
        lines.append("No review entries in this brief.")
    else:
        for idx, block in enumerate(blocks, start=1):
            lines.append(f"\n[{idx}] {block['question']}")
            if block["answer"]:
                lines.append(block["answer"])
            sources_str = _format_sources_line(block["sources"])
            if sources_str:
                lines.append(f"Citations: {sources_str}")

    filename = f"{_slugify_filename(title)}.txt"
    return "\n".join(lines).encode("utf-8"), "text/plain; charset=utf-8", filename


_BLOCK_SPLIT_RE = re.compile(r"(```[\s\S]*?```|\$\$[\s\S]*?\$\$)", re.MULTILINE)
_INLINE_MONO_RE = re.compile(r"(`[^`\n]+`|\$[^$\n]+\$)")


def _format_prose_xml(text: str, bold_font: str) -> str:
    escaped = escape(text)
    escaped = re.sub(r"\*\*(.+?)\*\*", rf'<font name="{bold_font}">\1</font>', escaped)
    return _apply_indic_fonts(escaped)


def _render_inline_markup(text: str, bold_font: str = "Helvetica-Bold", mono_font: str = "Courier") -> str:
    parts: list[str] = []
    last = 0
    for match in _INLINE_MONO_RE.finditer(text):
        if match.start() > last:
            parts.append(_format_prose_xml(text[last : match.start()], bold_font))
        token = match.group(0)
        inner = token[1:-1]
        parts.append(f'<font name="{mono_font}">{escape(inner)}</font>')
        last = match.end()
    if last < len(text):
        parts.append(_format_prose_xml(text[last:], bold_font))
    return "".join(parts)


def _draw_page_footer(canvas, doc) -> None:
    base_font, _ = _ensure_pdf_fonts()
    canvas.saveState()
    canvas.setFont(base_font, 8.5)
    canvas.setFillColor(colors.HexColor("#57534e"))
    page_num = canvas.getPageNumber()
    canvas.drawRightString(
        doc.pagesize[0] - doc.rightMargin,
        0.45 * inch,
        f"ClauseLens Brief · Page {page_num}",
    )
    canvas.restoreState()


def export_pdf(session: dict[str, Any]) -> tuple[bytes, str, str]:
    """Export dossier review brief as a formatted PDF using ReportLab with bundled Noto Sans fonts."""
    base_font, bold_font = _ensure_pdf_fonts()

    title = session.get("title") or "ClauseLens Brief"
    workspace = session.get("subject") or "Contracts"
    date_str = _format_date(session.get("created_at"))
    blocks = _group_qa_blocks(session.get("messages") or [])

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=0.7 * inch,
        rightMargin=0.7 * inch,
        topMargin=0.75 * inch,
        bottomMargin=0.8 * inch,
        title=title,
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "CL_Title",
        parent=styles["Heading1"],
        fontName=bold_font,
        fontSize=16,
        leading=20,
        textColor=colors.HexColor("#1c1917"),
        spaceAfter=4,
    )
    meta_style = ParagraphStyle(
        "CL_Meta",
        parent=styles["Normal"],
        fontName=base_font,
        fontSize=9.5,
        leading=13,
        textColor=colors.HexColor("#57534e"),
        spaceAfter=14,
    )
    question_style = ParagraphStyle(
        "CL_Query",
        parent=styles["Heading2"],
        fontName=bold_font,
        fontSize=11,
        leading=15,
        textColor=colors.HexColor("#064e3b"),
        backColor=colors.HexColor("#ecfdf5"),
        borderPadding=(6, 8, 6, 8),
        spaceBefore=8,
        spaceAfter=8,
    )
    body_style = ParagraphStyle(
        "CL_Body",
        parent=styles["Normal"],
        fontName=base_font,
        fontSize=10,
        leading=14.5,
        textColor=colors.HexColor("#1c1917"),
        spaceAfter=6,
    )
    mono_block_style = ParagraphStyle(
        "CL_Mono",
        parent=styles["Code"],
        fontName="Courier",
        fontSize=8.5,
        leading=11.5,
        textColor=colors.HexColor("#1c1917"),
        backColor=colors.HexColor("#f5f5f4"),
        leftIndent=8,
        rightIndent=8,
        borderPadding=6,
        spaceBefore=4,
        spaceAfter=8,
    )
    source_style = ParagraphStyle(
        "CL_Source",
        parent=styles["Normal"],
        fontName=base_font,
        fontSize=8.5,
        leading=12,
        textColor=colors.HexColor("#57534e"),
        spaceBefore=2,
        spaceAfter=12,
    )

    story: list[Any] = [
        Paragraph(_apply_indic_fonts(escape(title)), title_style),
        Paragraph(
            f"Workspace: <font name=\"{bold_font}\">{_apply_indic_fonts(escape(workspace))}</font>"
            f" &nbsp;|&nbsp; Date: {escape(date_str)}",
            meta_style,
        ),
    ]

    if not blocks:
        story.append(Paragraph("No review entries in this brief yet.", body_style))
    else:
        for idx, block in enumerate(blocks, start=1):
            q_xml = _apply_indic_fonts(escape(block["question"]))
            story.append(Paragraph(f"{idx}. {q_xml}", question_style))

            answer_text = block["answer"] or ""
            for segment in _BLOCK_SPLIT_RE.split(answer_text):
                if not segment or not segment.strip():
                    continue
                stripped = segment.strip()
                if stripped.startswith("```") and stripped.endswith("```"):
                    inner_lines = stripped[3:-3].splitlines()
                    if inner_lines and re.match(r"^[a-zA-Z0-9_+-]+$", inner_lines[0].strip()):
                        inner_lines = inner_lines[1:]
                    story.append(Preformatted("\n".join(inner_lines), mono_block_style))
                elif stripped.startswith("$$") and stripped.endswith("$$"):
                    story.append(Preformatted(stripped[2:-2].strip(), mono_block_style))
                else:
                    for line in segment.splitlines():
                        line_stripped = line.strip()
                        if not line_stripped:
                            continue
                        clean_heading = re.sub(r"^#{1,6}\s*", "", line_stripped)
                        if line_stripped.startswith("#"):
                            story.append(
                                Paragraph(
                                    f'<font name="{bold_font}">{_render_inline_markup(clean_heading, bold_font)}</font>',
                                    body_style,
                                )
                            )
                        else:
                            story.append(
                                Paragraph(_render_inline_markup(line_stripped, bold_font), body_style)
                            )

            sources_str = _format_sources_line(block["sources"])
            if sources_str:
                story.append(
                    Paragraph(f"Citations: {_apply_indic_fonts(escape(sources_str))}", source_style)
                )
            else:
                story.append(Spacer(1, 6))

    doc.build(story, onFirstPage=_draw_page_footer, onLaterPages=_draw_page_footer)
    filename = f"{_slugify_filename(title)}.pdf"
    return buffer.getvalue(), "application/pdf", filename
