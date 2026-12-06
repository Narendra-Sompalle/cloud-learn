"""Strict allow-list sanitizer for uploaded lesson HTML fragments."""
from html import escape
from html.parser import HTMLParser
from urllib.parse import urlsplit
import base64
import binascii
import re

from app.infrastructure.storage import validate_image, validate_video


ALLOWED_TAGS = {
    "a", "abbr", "b", "blockquote", "br", "caption", "code", "dd", "del",
    "details", "div", "dl", "dt", "em", "figcaption", "figure", "h1", "h2",
    "h3", "h4", "h5", "h6", "hr", "i", "ins", "kbd", "li", "mark", "ol",
    "p", "pre", "s", "samp", "small", "span", "strong", "sub", "summary",
    "sup", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "u", "ul", "img", "video", "source",
}
QUESTION_TAGS = ALLOWED_TAGS | {"input", "select", "option", "label", "button", "form"}
VOID_TAGS = {"br", "hr", "img", "source", "input"}
DROP_CONTENT_TAGS = {
    "script", "style", "iframe", "frame", "frameset", "object", "embed", "applet",
    "svg", "math", "template", "noscript", "form", "head", "meta", "link", "base",
}
DROP_CONTENT_VOID_TAGS = {"meta", "link", "base", "embed"}


def _safe_href(value: str) -> bool:
    parsed = urlsplit(value.strip())
    return parsed.scheme.lower() in {"", "http", "https", "mailto"} and not value.strip().startswith("//")


def _safe_image_src(value: str) -> bool:
    match = re.fullmatch(r"data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})", value.strip(), flags=re.IGNORECASE)
    if not match:
        return False
    mime = f"image/{match.group(1).lower()}"
    try:
        image = base64.b64decode(match.group(2), validate=True)
    except (binascii.Error, ValueError):
        return False
    return validate_image(image, mime)


def _safe_video_src(value: str) -> bool:
    match = re.fullmatch(r"data:video/(mp4|webm|ogg);base64,([A-Za-z0-9+/]+={0,2})", value.strip(), flags=re.IGNORECASE)
    if not match:
        return False
    mime = f"video/{match.group(1).lower()}"
    try:
        video = base64.b64decode(match.group(2), validate=True)
    except (binascii.Error, ValueError):
        return False
    return validate_video(video, mime)


class _LessonSanitizer(HTMLParser):
    def __init__(self, *, question: bool = False):
        super().__init__(convert_charrefs=True)
        self.question = question
        self.output: list[str] = []
        self.blocked: list[str] = []
        self.open_tags: list[str] = []

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if self.blocked:
            if tag in DROP_CONTENT_TAGS and tag not in DROP_CONTENT_VOID_TAGS:
                self.blocked.append(tag)
            return
        if tag in DROP_CONTENT_VOID_TAGS:
            return
        if tag in DROP_CONTENT_TAGS and not (self.question and tag == "form"):
            self.blocked.append(tag)
            return
        # Full-document wrappers are stripped; only their body content is saved.
        if tag in {"html", "body"}:
            return
        allowed_tags = QUESTION_TAGS if self.question else ALLOWED_TAGS
        if tag not in allowed_tags:
            return

        clean_attrs = []
        attrs = dict(attrs)
        if tag == "a":
            href = attrs.get("href")
            if href and _safe_href(href):
                clean_attrs.append(("href", href))
                # Allow safe links to open outside the lesson's sandbox.
                clean_attrs.append(("target", "_blank"))
                clean_attrs.append(("rel", "noopener noreferrer"))
            for name in ("title",):
                if attrs.get(name) is not None:
                    clean_attrs.append((name, attrs[name]))
        elif tag in {"td", "th"}:
            for name in ("colspan", "rowspan"):
                value = attrs.get(name, "")
                if value.isdigit() and 1 <= int(value) <= 100:
                    clean_attrs.append((name, value))
        elif tag == "ol":
            value = attrs.get("start", "")
            if value.isdigit() and 1 <= int(value) <= 100000:
                clean_attrs.append(("start", value))
        elif tag == "img":
            src = attrs.get("src", "")
            if not _safe_image_src(src):
                return
            clean_attrs.append(("src", src))
            clean_attrs.append(("alt", attrs.get("alt", "")))
            for name in ("width", "height"):
                value = attrs.get(name, "")
                if value.isdigit() and 1 <= int(value) <= 10000:
                    clean_attrs.append((name, value))
        elif tag in {"video", "source"}:
            src = attrs.get("src", "")
            if src and _safe_video_src(src):
                clean_attrs.append(("src", src))
            elif tag == "source":
                return
            if tag == "video":
                if "controls" in attrs:
                    clean_attrs.append(("controls", ""))
                if attrs.get("preload") in {"none", "metadata", "auto"}:
                    clean_attrs.append(("preload", attrs["preload"]))
                for name in ("width", "height"):
                    value = attrs.get(name, "")
                    if value.isdigit() and 1 <= int(value) <= 10000:
                        clean_attrs.append((name, value))
            elif attrs.get("type") in {"video/mp4", "video/webm", "video/ogg"}:
                clean_attrs.append(("type", attrs["type"]))
        if self.question:
            if attrs.get("draggable") == "true":
                clean_attrs.append(("draggable", "true"))
            for name in ("data-option-id", "data-statement-id", "data-response-id", "data-drag-item-id", "data-drop-target-id", "data-hotspot-id"):
                value = attrs.get(name)
                if value and len(value) <= 100 and re.fullmatch(r"[A-Za-z0-9_.:-]+", value):
                    clean_attrs.append((name, value))
            if tag in {"input", "select", "option", "button", "label"}:
                for name in ("name", "value", "type", "for", "multiple", "disabled", "required", "placeholder", "min", "max", "step"):
                    value = attrs.get(name)
                    if value is None:
                        continue
                    if name == "type" and value not in {"radio", "checkbox", "text", "hidden", "number", "button"}:
                        continue
                    if name in {"multiple", "disabled", "required"}:
                        clean_attrs.append((name, ""))
                    elif name in {"name", "value", "type", "for", "placeholder"} and len(value) <= 500:
                        clean_attrs.append((name, value))
                    elif name in {"min", "max", "step"} and len(value) <= 20 and re.fullmatch(r"[0-9.]+", value):
                        clean_attrs.append((name, value))
        # Classes support code-language labels and common lesson callout styling.
        classes = attrs.get("class", "")
        safe_classes = [
            item for item in classes.split()
            if item and all(char.isalnum() or char in "_-" for char in item)
        ][:8]
        if safe_classes:
            clean_attrs.append(("class", " ".join(safe_classes)))
        aria_label = attrs.get("aria-label")
        if aria_label is not None:
            clean_attrs.append(("aria-label", aria_label))

        rendered = "".join(
            f' {name}="{escape(value, quote=True)}"'
            for name, value in clean_attrs if value is not None
        )
        self.output.append(f"<{tag}{rendered}>")
        if tag not in VOID_TAGS:
            self.open_tags.append(tag)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag.lower() not in VOID_TAGS:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        tag = tag.lower()
        if self.blocked:
            if tag in self.blocked:
                index = len(self.blocked) - 1 - self.blocked[::-1].index(tag)
                del self.blocked[index:]
            return
        allowed_tags = QUESTION_TAGS if self.question else ALLOWED_TAGS
        if tag in {"html", "body"} or tag not in allowed_tags or tag in VOID_TAGS:
            return
        if tag in self.open_tags:
            index = len(self.open_tags) - 1 - self.open_tags[::-1].index(tag)
            closing = self.open_tags[index:]
            del self.open_tags[index:]
            self.output.extend(f"</{name}>" for name in reversed(closing))

    def handle_data(self, data):
        if not self.blocked:
            self.output.append(escape(data, quote=False))

    def handle_comment(self, _data):
        return


def sanitize_lesson_html(raw: bytes, *, max_bytes: int, question: bool = False) -> str:
    if len(raw) > max_bytes:
        raise ValueError("HTML file exceeds the configured upload size")
    try:
        source = raw.decode("utf-8", errors="strict")
    except UnicodeDecodeError as exc:
        raise ValueError("HTML file must use valid UTF-8 encoding") from exc
    if not source.strip():
        raise ValueError("HTML lesson content cannot be empty")
    sanitizer = _LessonSanitizer(question=question)
    try:
        sanitizer.feed(source)
        sanitizer.close()
    except Exception as exc:
        raise ValueError("HTML lesson content could not be parsed") from exc
    while sanitizer.open_tags:
        sanitizer.output.append(f"</{sanitizer.open_tags.pop()}>")
    result = "".join(sanitizer.output).strip()
    if not result:
        raise ValueError("HTML lesson has no supported content after sanitization")
    return result
