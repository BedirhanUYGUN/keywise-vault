"""Sifre / turetilmis authKey dogrulama (ADR-009).

zkn-v2 istemciler sunucuya ham sifre degil `kw2.<43 base64url>` biciminde
turetilmis bir authKey gonderir. Ham sifrenin karmasikligi client'ta
dogrulanir; sunucu authKey bicimini kabul eder, ham sifre gelen legacy
isteklerde ise eski karmasiklik kurallarini uygular.
"""

import re
from typing import Optional

AUTH_KEY_PATTERN = re.compile(r"^kw2\.[A-Za-z0-9_-]{43}$")


def is_derived_auth_key(value: str) -> bool:
    return bool(AUTH_KEY_PATTERN.match(value or ""))


def password_strength_error(password: str) -> Optional[str]:
    """Kural ihlali varsa mesaj, yoksa None. authKey bicimi her zaman gecerlidir."""
    pw = password or ""
    if is_derived_auth_key(pw):
        return None
    if len(pw) < 8:
        return "password must be at least 8 characters"
    if not re.search(r"[a-z]", pw):
        return "password must include at least one lowercase character"
    if not re.search(r"[A-Z]", pw):
        return "password must include at least one uppercase character"
    if not re.search(r"\d", pw):
        return "password must include at least one digit"
    if not re.search(r"[^A-Za-z0-9]", pw):
        return "password must include at least one special character"
    return None
