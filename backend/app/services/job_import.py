"""Fetch and extract structured job posting metadata from a public URL."""

from __future__ import annotations

import html as html_lib
import ipaddress
import json
import re
import socket
import time
import urllib.error
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from typing import Any

from app.core.errors import BusinessRuleError
from app.services.activity_log import record_external_api_call

_MAX_HTML_BYTES = 2_000_000
_FETCH_TIMEOUT_SECONDS = 8.0
_USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

_KNOWN_ATS_HOSTS = {
    "gupy.io",
    "greenhouse.io",
    "lever.co",
    "ashbyhq.com",
    "workable.com",
    "recruitee.com",
    "bamboohr.com",
    "smartrecruiters.com",
    "inhire.app",
    "solides.jobs",
    "vagas.com.br",
}

_GENERIC_SITE_NAMES = {
    "gupy",
    "greenhouse",
    "lever",
    "workable",
    "ashby",
    "linkedin",
    "inhire",
    "vagas",
    "vagas.com.br",
    "careers",
    "carreiras",
    "jobs",
}


def _validate_public_url(url: str) -> urllib.parse.SplitResult:
    """Ensure URL uses http/https and resolves exclusively to public IP addresses."""
    try:
        parsed = urllib.parse.urlsplit(url.strip())
    except ValueError as exc:
        raise BusinessRuleError("URL inválida.") from exc

    if parsed.scheme.lower() not in {"http", "https"}:
        raise BusinessRuleError("URL não permitida. Use http:// ou https://.")

    hostname = parsed.hostname
    if not hostname:
        raise BusinessRuleError("URL inválida: domínio ausente.")

    lowered_host = hostname.lower()
    if lowered_host in {"localhost", "localhost.localdomain"} or lowered_host.endswith(".local"):
        raise BusinessRuleError("URL não permitida.")

    port = parsed.port or (443 if parsed.scheme.lower() == "https" else 80)
    try:
        addr_info = socket.getaddrinfo(hostname, port, proto=socket.IPPROTO_TCP)
    except socket.gaierror as exc:
        raise BusinessRuleError("Não foi possível resolver o domínio da vaga.") from exc

    if not addr_info:
        raise BusinessRuleError("Não foi possível resolver o domínio da vaga.")

    for entry in addr_info:
        ip_str = entry[4][0]
        try:
            ip_obj = ipaddress.ip_address(ip_str)
        except ValueError as exc:
            raise BusinessRuleError("URL não permitida.") from exc

        if (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
        ):
            raise BusinessRuleError("URL não permitida.")

    return parsed


class _SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Validate every redirect hop against SSRF rules."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[override]
        _validate_public_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch_html(url: str) -> str:
    """Download up to 2 MB of HTML from a validated public URL."""
    _validate_public_url(url)
    opener = urllib.request.build_opener(_SafeRedirectHandler)
    request = urllib.request.Request(
        url.strip(),
        headers={
            "User-Agent": _USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7",
        },
    )
    started = time.perf_counter()
    parsed_host = urllib.parse.urlsplit(url.strip()).hostname or "unknown"
    try:
        with opener.open(request, timeout=_FETCH_TIMEOUT_SECONDS) as response:
            status_code = getattr(response, "status", 200)
            raw = response.read(_MAX_HTML_BYTES + 1)
            charset = response.headers.get_content_charset() or "utf-8"
        duration_ms = int((time.perf_counter() - started) * 1000)
        record_external_api_call(
            provider="job_scraper",
            module="jobs",
            action="job_import.fetch_url",
            path=parsed_host,
            status="success",
            status_code=status_code,
            duration_ms=duration_ms,
            summary=f"Importação de vaga em {parsed_host} ({status_code})",
            metadata={"host": parsed_host, "bytes": len(raw)},
        )
    except BusinessRuleError:
        raise
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        duration_ms = int((time.perf_counter() - started) * 1000)
        http_code = exc.code if isinstance(exc, urllib.error.HTTPError) else None
        record_external_api_call(
            provider="job_scraper",
            module="jobs",
            action="job_import.fetch_url",
            path=parsed_host,
            status="error",
            status_code=http_code,
            duration_ms=duration_ms,
            summary=f"Falha ao importar vaga de {parsed_host}",
            metadata={"host": parsed_host, "error_type": type(exc).__name__},
        )
        raise BusinessRuleError("Não foi possível acessar a página da vaga.") from exc

    if len(raw) > _MAX_HTML_BYTES:
        raw = raw[:_MAX_HTML_BYTES]

    try:
        return raw.decode(charset, errors="replace")
    except LookupError:
        return raw.decode("utf-8", errors="replace")


class _JobHTMLParser(HTMLParser):
    """Collect JSON-LD scripts, meta tags, <title>, and first <h1>."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.json_ld_blocks: list[str] = []
        self.meta: dict[str, str] = {}
        self.title_parts: list[str] = []
        self.h1_parts: list[str] = []
        self._in_title = False
        self._in_h1 = False
        self._h1_done = False
        self._in_json_ld = False
        self._current_script: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_lower = tag.lower()
        attr_map = {k.lower(): (v or "") for k, v in attrs}

        if tag_lower == "title":
            self._in_title = True
        elif tag_lower == "h1" and not self._h1_done:
            self._in_h1 = True
        elif tag_lower == "script":
            script_type = attr_map.get("type", "").lower().split(";")[0].strip()
            if script_type == "application/ld+json":
                self._in_json_ld = True
                self._current_script = []
        elif tag_lower == "meta":
            key = (attr_map.get("property") or attr_map.get("name") or "").strip().lower()
            content = attr_map.get("content", "").strip()
            if key and content and key not in self.meta:
                self.meta[key] = content

    def handle_endtag(self, tag: str) -> None:
        tag_lower = tag.lower()
        if tag_lower == "title":
            self._in_title = False
        elif tag_lower == "h1" and self._in_h1:
            self._in_h1 = False
            self._h1_done = True
        elif tag_lower == "script" and self._in_json_ld:
            self._in_json_ld = False
            raw_json = "".join(self._current_script).strip()
            if raw_json:
                self.json_ld_blocks.append(raw_json)
            self._current_script = []

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title_parts.append(data)
        elif self._in_h1:
            self.h1_parts.append(data)
        elif self._in_json_ld:
            self._current_script.append(data)


class _TextStripper(HTMLParser):
    """Strip HTML tags from rich descriptions while keeping readable line breaks."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.chunks: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() in {"br", "p", "div", "li", "h1", "h2", "h3", "h4"}:
            self.chunks.append("\n")

    def handle_data(self, data: str) -> None:
        self.chunks.append(data)


def _strip_html(raw: str | None) -> str:
    if not raw:
        return ""
    unescaped = html_lib.unescape(raw)
    stripper = _TextStripper()
    stripper.feed(unescaped)
    text = "".join(stripper.chunks)
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.splitlines()]
    compact = "\n".join(line for line in lines if line)
    return compact.strip()


def _clean_line(raw: str | None) -> str:
    if not raw:
        return ""
    return re.sub(r"\s+", " ", html_lib.unescape(raw)).strip()


def _truncate(value: str | None, limit: int) -> str | None:
    if not value:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) <= limit:
        return cleaned
    return cleaned[: limit - 1].rstrip() + "…"


def _find_job_posting_node(data: Any) -> dict[str, Any] | None:
    """Recursively locate a JSON-LD object with @type JobPosting."""
    if isinstance(data, list):
        for item in data:
            found = _find_job_posting_node(item)
            if found is not None:
                return found
        return None

    if isinstance(data, dict):
        raw_type = data.get("@type")
        types = [raw_type] if isinstance(raw_type, str) else (raw_type if isinstance(raw_type, list) else [])
        if any(isinstance(t, str) and t.lower() == "jobposting" for t in types):
            return data
        for key in ("@graph", "mainEntity", "itemListElement"):
            if key in data:
                found = _find_job_posting_node(data[key])
                if found is not None:
                    return found
    return None


def _extract_location(node: dict[str, Any]) -> str | None:
    parts: list[str] = []
    loc_type = str(node.get("jobLocationType") or "").upper()
    is_remote = "TELECOMMUTE" in loc_type or "REMOTE" in loc_type

    raw_loc = node.get("jobLocation")
    locations = raw_loc if isinstance(raw_loc, list) else ([raw_loc] if raw_loc else [])
    for loc in locations:
        if isinstance(loc, str):
            cleaned = _clean_line(loc)
            if cleaned:
                parts.append(cleaned)
        elif isinstance(loc, dict):
            address = loc.get("address")
            if isinstance(address, str):
                cleaned = _clean_line(address)
                if cleaned:
                    parts.append(cleaned)
            elif isinstance(address, dict):
                locality = _clean_line(str(address.get("addressLocality") or ""))
                region = _clean_line(str(address.get("addressRegion") or ""))
                country = _clean_line(str(address.get("addressCountry") or ""))
                city_state = ", ".join(x for x in (locality, region) if x)
                label = city_state or country
                if label and label not in parts:
                    parts.append(label)

    location_str = " / ".join(parts)
    if is_remote and location_str:
        return f"Remoto · {location_str}"
    if is_remote:
        return "Remoto"
    return location_str or None


def _format_number(val: Any) -> str | None:
    if val is None or val == "":
        return None
    try:
        num = float(val)
    except (TypeError, ValueError):
        return _clean_line(str(val)) or None
    if num <= 0:
        return None
    if num.is_integer():
        return f"{int(num):,}".replace(",", ".")
    return f"{num:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def _extract_salary(node: dict[str, Any]) -> str | None:
    base = node.get("baseSalary") or node.get("estimatedSalary")
    if isinstance(base, list) and base:
        base = base[0]
    if isinstance(base, (str, int, float)):
        return _clean_line(str(base)) or None
    if not isinstance(base, dict):
        return None

    currency = _clean_line(str(base.get("currency") or "")).upper()
    prefix = "R$" if currency == "BRL" else (currency or "R$")

    value = base.get("value")
    if isinstance(value, dict):
        min_v = _format_number(value.get("minValue"))
        max_v = _format_number(value.get("maxValue"))
        exact_v = _format_number(value.get("value"))
        if min_v and max_v and min_v != max_v:
            return f"{prefix} {min_v} - {max_v}".strip()
        if exact_v or min_v or max_v:
            return f"{prefix} {exact_v or min_v or max_v}".strip()
    elif value is not None:
        formatted = _format_number(value)
        if formatted:
            return f"{prefix} {formatted}".strip()

    return None


def _infer_company_from_url(url: str) -> str | None:
    parsed = urllib.parse.urlsplit(url)
    host = (parsed.hostname or "").lower().removeprefix("www.")
    if not host:
        return None

    path_segments = [seg for seg in parsed.path.split("/") if seg]

    # Subdomain-based ATS (e.g. nubank.gupy.io, acme.inhire.app, empresa.recruitee.com)
    for ats in _KNOWN_ATS_HOSTS:
        if host.endswith(f".{ats}"):
            sub = host[: -(len(ats) + 1)].split(".")[0]
            if sub and sub not in {"jobs", "boards", "apply", "careers", "vagas", "portal"}:
                return sub.replace("-", " ").title()

        # Path-based ATS (e.g. jobs.lever.co/nubank/..., boards.greenhouse.io/vercel/...)
        if (host == ats or host.endswith(f".{ats}")) and path_segments:
            first_seg = path_segments[0]
            if first_seg.lower() not in {"jobs", "job", "vagas", "vaga", "en", "pt", "companies"}:
                return first_seg.replace("-", " ").title()

    stem = host.split(".")[0]
    if stem and stem not in _GENERIC_SITE_NAMES:
        return stem.replace("-", " ").title()
    return None


def _split_title_and_company(raw_title: str) -> tuple[str, str | None]:
    """Split composite page titles like 'Senior Engineer - Acme Corp' or 'Vaga na Nubank'."""
    for sep in (" | ", " — ", " – ", " - "):
        if sep in raw_title:
            parts = [p.strip() for p in raw_title.split(sep) if p.strip()]
            if len(parts) >= 2:
                left, right = parts[0], parts[-1]
                if right.lower() in _GENERIC_SITE_NAMES and len(parts) >= 3:
                    right = parts[-2]
                company = None if right.lower() in _GENERIC_SITE_NAMES else right
                return left, company
    return raw_title, None


def parse_job_html(html: str, url: str) -> dict[str, str | None]:
    """Parse HTML into JobApplicationCreate-compatible fields."""
    parser = _JobHTMLParser()
    parser.feed(html)

    role_title: str | None = None
    company: str | None = None
    location: str | None = None
    salary_range: str | None = None
    notes: str | None = None

    # 1. JSON-LD JobPosting
    for block in parser.json_ld_blocks:
        try:
            loaded = json.loads(block)
        except json.JSONDecodeError:
            continue
        posting = _find_job_posting_node(loaded)
        if posting is None:
            continue

        role_title = _clean_line(str(posting.get("title") or "")) or None
        org = posting.get("hiringOrganization")
        if isinstance(org, dict):
            company = _clean_line(str(org.get("name") or "")) or None
        elif isinstance(org, str):
            company = _clean_line(org) or None

        location = _extract_location(posting)
        salary_range = _extract_salary(posting)
        desc = _strip_html(str(posting.get("description") or ""))
        if desc:
            notes = _truncate(desc, 2000)
        break

    # 2. Fallback / enrichment from OpenGraph, meta, <h1>, <title>
    raw_og_title = _clean_line(
        parser.meta.get("og:title")
        or parser.meta.get("twitter:title")
        or "".join(parser.h1_parts)
        or "".join(parser.title_parts)
    )
    if not role_title and raw_og_title:
        extracted_role, extracted_company = _split_title_and_company(raw_og_title)
        role_title = extracted_role or None
        if not company and extracted_company:
            company = extracted_company

    if not company:
        site_name = _clean_line(
            parser.meta.get("og:site_name") or parser.meta.get("application-name")
        )
        if site_name and site_name.lower() not in _GENERIC_SITE_NAMES:
            company = site_name

    if not company:
        company = _infer_company_from_url(url)

    if not notes:
        meta_desc = _strip_html(
            parser.meta.get("og:description")
            or parser.meta.get("twitter:description")
            or parser.meta.get("description")
        )
        if meta_desc:
            notes = _truncate(meta_desc, 2000)

    role_title = _truncate(role_title, 200)
    company = _truncate(company, 160) or "Empresa não identificada"

    if not role_title:
        raise BusinessRuleError(
            "Não encontrei os dados da vaga nessa página. Cadastre manualmente."
        )

    return {
        "company": company,
        "role_title": role_title,
        "location": _truncate(location, 160),
        "salary_range": _truncate(salary_range, 120),
        "notes": _truncate(notes, 3000),
    }
