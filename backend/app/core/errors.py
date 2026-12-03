"""Domain-level exceptions mapped to HTTP errors at the API boundary."""

from fastapi import HTTPException, status


class DomainError(Exception):
    """Base exception for application domain errors."""


class NotFoundError(DomainError):
    """Raised when a requested resource does not exist."""


class ConflictError(DomainError):
    """Raised when an operation violates uniqueness or state constraints."""


class BusinessRuleError(DomainError):
    """Raised when an operation violates a business rule."""


def http_exception_from_domain(exc: DomainError) -> HTTPException:
    """Translate a domain exception into an appropriate FastAPI HTTPException."""
    if isinstance(exc, NotFoundError):
        return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    if isinstance(exc, ConflictError):
        return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
    if isinstance(exc, BusinessRuleError):
        return HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        )
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
