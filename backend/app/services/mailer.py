"""Send branded transactional emails through Brevo HTTPS or SMTP with STARTTLS."""

import smtplib
import ssl
from email.errors import MessageError
from email.headerregistry import Address
from email.message import EmailMessage
from html import escape

import httpx
import structlog

from app.core.config import settings

log = structlog.get_logger("cloudpath.mail")


def _message(
    sender: Address,
    recipient: Address,
    display_name: str | None,
    *,
    subject: str,
    body: str,
    action_label: str | None,
    action_url: str | None,
    footer: str,
) -> EmailMessage:
    name = " ".join((display_name or "").split())
    greeting = f"Hi {name}," if name else "Hi there,"
    message = EmailMessage()
    message["From"] = sender
    message["To"] = recipient
    message["Subject"] = subject
    text_action = f"{action_label}\n{action_url}\n\n" if action_label and action_url else ""
    html_action = ""
    if action_label and action_url:
        html_action = (
            f'<a href="{escape(action_url, quote=True)}" style="display:inline-block;background:#1756a9;'
            'color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold;">'
            f"{escape(action_label)}</a>"
        )
    message.set_content(
        f"{greeting}\n\n{body}\n\n{text_action}"
        f"The Cloud Learning team\n\n{footer}\n"
    )
    message.add_alternative(f"""\
<!doctype html>
<html lang="en">
<body style="margin:0;padding:24px 12px;background:#f1f5fa;color:#23354b;font-family:Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"
             style="max-width:560px;background:#ffffff;border:1px solid #dce4ee;border-radius:16px;">
        <tr><td style="padding:28px 28px 0;color:#234f8a;font-size:16px;font-weight:bold;">
          Cloud Learning
        </td></tr>
        <tr><td style="padding:16px 28px 28px;font-size:16px;line-height:1.6;">
          <h1 style="margin:0 0 16px;color:#182c46;font-size:26px;line-height:1.25;">
            {escape(subject)}
          </h1>
          <p style="margin:0 0 12px;">{escape(greeting)}</p>
          <p style="margin:0 0 22px;">{escape(body)}</p>
          {html_action}
          <p style="margin:24px 0 0;">The Cloud Learning team</p>
        </td></tr>
        <tr><td style="padding:18px 28px;border-top:1px solid #dce4ee;color:#526278;
                       font-size:13px;line-height:1.5;">
          {escape(footer)}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>
""", subtype="html")
    return message


def _send_brevo(message: EmailMessage, sender: Address, recipient: Address, api_key: str) -> bool:
    response = httpx.post(
        "https://api.brevo.com/v3/smtp/email",
        headers={"api-key": api_key},
        json={
            "sender": {"name": sender.display_name, "email": sender.addr_spec},
            "to": [{"email": recipient.addr_spec}],
            "subject": str(message["Subject"]),
            "htmlContent": message.get_body(preferencelist=("html",)).get_content(),
        },
        timeout=10,
    )
    if not response.is_success:
        log.warning("email_delivery_failed", provider="brevo", status_code=response.status_code)
        return False
    return True


def send_branded_email(
    email: str,
    display_name: str | None,
    *,
    subject: str,
    body: str,
    footer: str,
    action_label: str | None = None,
    action_url: str | None = None,
) -> bool:
    """Return whether the configured provider accepted the message."""
    brevo_key = settings.brevo_api_key.get_secret_value().strip() if settings.brevo_api_key else ""
    brevo_sender = (settings.brevo_from_email or "").strip()
    use_brevo = bool(brevo_key or brevo_sender)
    host = (settings.smtp_host or "").strip()
    username = (settings.smtp_username or "").strip()
    app_password = settings.smtp_app_password
    password = app_password.get_secret_value() if app_password else ""
    if use_brevo:
        if not brevo_key or not brevo_sender:
            log.warning("email_delivery_not_configured", provider="brevo")
            return False
        from_email = brevo_sender
    else:
        from_email = (settings.smtp_from_email or username).strip()
        if not all((host, username, password, from_email)):
            return False

    try:
        sender = Address(display_name="Cloud Learning", addr_spec=from_email)
        recipient = Address(addr_spec=email)
        message = _message(sender, recipient, display_name, subject=subject, body=body,
                           action_label=action_label, action_url=action_url, footer=footer)
        if use_brevo:
            return _send_brevo(message, sender, recipient, brevo_key)
        with smtplib.SMTP(host, settings.smtp_port, timeout=10) as smtp:
            smtp.starttls(context=ssl.create_default_context())
            smtp.login(username, password)
            smtp.send_message(message, from_addr=sender.addr_spec, to_addrs=[recipient.addr_spec])
    except (httpx.RequestError, OSError, ValueError, MessageError) as exc:
        log.warning("email_delivery_failed", provider="brevo" if use_brevo else "smtp",
                    error_type=type(exc).__name__)
        return False
    return True
