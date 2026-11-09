"""Derived public-only search keys shared with the data migration."""


def public_context_values(context: dict) -> list[str]:
    values = [context.get(key, "") for key in ("description", "resource", "serverName", "host")]
    values.extend(context.get("permissions", []))
    for project in context.get("hostedProjects", []):
        values.extend(project.get(key, "") for key in ("name", "path", "url"))
    return [value for value in values if isinstance(value, str)]


def search_keys(
    *, record_id, name: str, provider: str, key_name: str, context: dict, tags: list[str]
) -> dict[str, str]:
    values = [str(record_id), name, provider, key_name, *tags, *public_context_values(context)]
    # Queries collapse whitespace, so a newline between fields cannot match a
    # normalized query across adjacent fields. No JSON keys or ciphertext enter.
    return {
        "search_document": "\n".join(" ".join(value.split()).casefold() for value in values),
        "search_host": context.get("host", "").casefold(),
        "search_permissions": "\n"
        + "\n".join(item.casefold() for item in context.get("permissions", []))
        + "\n",
        "search_resource": context.get("resource", "").casefold(),
    }
