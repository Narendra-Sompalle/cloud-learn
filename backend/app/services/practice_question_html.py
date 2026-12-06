"""Helpers for answerable, authored HTML practice questions."""

import html
import re


def html_has_response_controls(markup: str) -> bool:
    if re.search(r"data-hotspot-id|data-drop-target-id", markup, re.IGNORECASE):
        return True
    if re.search(
        r"<input\b(?=[^>]*(?:\btype\s*=\s*['\"]?(?:radio|checkbox|text|number)|\bdata-response-id|\bdata-option-id|\bname\s*=))",
        markup,
        re.IGNORECASE,
    ):
        return True
    return bool(re.search(r"<select\b(?=[^>]*(?:\bdata-response-id|\bdata-statement-id|\bname\s*=))", markup, re.IGNORECASE))


def normalize_html_answer_key(answer_key, markup: str) -> dict:
    """Map supported answer-key shapes to the response keys posted by HTML forms."""
    if not isinstance(answer_key, dict):
        answer_key = {"answer": answer_key} if answer_key is not None else {}

    responses = answer_key.get("responses")
    if isinstance(responses, dict) and responses:
        return {str(key): value for key, value in responses.items()}
    matches = answer_key.get("matches")
    if isinstance(matches, dict) and matches:
        return {str(key): value for key, value in matches.items()}
    if isinstance(matches, list) and matches:
        mapped = {}
        for pair in matches:
            if not isinstance(pair, dict):
                continue
            target = pair.get("target_id", pair.get("target"))
            item = pair.get("item_id", pair.get("item"))
            if target is not None and item is not None:
                mapped[str(target)] = str(item)
        if mapped:
            return mapped

    control_values: dict[str, list[str]] = {}
    control_types: dict[str, set[str]] = {}

    def attrs_from(tag: str) -> dict[str, str]:
        return {
            name.lower(): html.unescape(value or "")
            for name, _, value in re.findall(
                r"([\w:-]+)\s*=\s*(['\"])(.*?)\2",
                tag,
                re.IGNORECASE | re.DOTALL,
            )
        }

    for tag in re.findall(r"<input\b[^>]*>", markup, re.IGNORECASE):
        attrs = attrs_from(tag)
        kind = attrs.get("type", "text").lower()
        if kind not in {"radio", "checkbox", "text", "number"}:
            continue
        group = attrs.get("data-response-id") or attrs.get("data-statement-id") or attrs.get("name") or "answer"
        value = attrs.get("data-option-id") or attrs.get("value")
        if value:
            control_values.setdefault(group, []).append(value)
            control_types.setdefault(group, set()).add(kind)

    for match in re.finditer(r"<select\b([^>]*)>(.*?)</select\s*>", markup, re.IGNORECASE | re.DOTALL):
        attrs = attrs_from(match.group(1))
        group = attrs.get("data-response-id") or attrs.get("data-statement-id") or attrs.get("name") or "answer"
        control_types.setdefault(group, set()).add("select")
        for option_tag in re.findall(r"<option\b[^>]*>", match.group(2), re.IGNORECASE):
            option_attrs = attrs_from(option_tag)
            value = option_attrs.get("data-option-id") or option_attrs.get("value")
            if value:
                control_values.setdefault(group, []).append(value)

    option_ids = answer_key.get("option_ids")
    if isinstance(option_ids, list) and option_ids:
        selected = {str(value).strip().casefold() for value in option_ids}
        result = {}
        for group, values in control_values.items():
            matches_for_group = [value for value in values if value.casefold() in selected]
            if matches_for_group:
                result[group] = matches_for_group if "checkbox" in control_types.get(group, set()) or len(matches_for_group) > 1 else matches_for_group[0]
        return result

    if "answer" in answer_key:
        value = answer_key["answer"]
        # Match a generic key to the authored HTML control group where possible.
        group = next(iter(control_types), "answer")
        if isinstance(value, (str, int, float)) and control_values.get(group):
            if str(value).strip().casefold() not in {item.casefold() for item in control_values[group]}:
                return {}
        return {group: value}

    if len(answer_key) == 1:
        return {str(key): value for key, value in answer_key.items()}
    # An empty Gemini answer_key shell is not a scoreable key.
    if set(answer_key).issubset({"option_ids", "responses", "matches"}):
        return {}
    return answer_key
