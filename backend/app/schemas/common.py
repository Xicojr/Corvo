"""Shared validation helpers for Pydantic schemas."""


def normalize_required_text(value: str, field_label: str) -> str:
    """Strip whitespace and reject empty required strings."""
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{field_label} não pode ficar em branco.")
    return cleaned


def normalize_optional_text(value: str | None) -> str | None:
    """Strip whitespace and convert blank optional strings to None."""
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None
