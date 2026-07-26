"""
Sole — Caregiver Alert Notifications

Real SMTP email delivery for caregiver alerts, sent via Gmail. Previously,
AlertLog rows were written to the database whenever a risk threshold was
crossed, but nothing ever actually notified the caregiver — the "sent" alert
was mock only.

Gmail-specific setup notes:
  - SMTP_PASSWORD must be a Google Account "App Password" (Google Account ->
    Security -> 2-Step Verification -> App Passwords), NOT your normal Gmail
    login password. Gmail rejects plain-password SMTP auth outright.
  - App Passwords require 2-Step Verification to be enabled on the account.
  - Gmail requires the SMTP `From` address to match the authenticated
    account (or a verified alias of it) — it silently rewrites/rejects a
    `From` that doesn't, so SMTP_FROM_EMAIL defaults to SMTP_USERNAME below.
"""

import os
import smtplib
import ssl
from email.mime.text import MIMEText

SMTP_HOST = os.environ.get('SMTP_HOST', 'smtp.gmail.com')
SMTP_PORT = int(os.environ.get('SMTP_PORT', 587))
SMTP_USERNAME = os.environ.get('SMTP_USERNAME', '')
SMTP_PASSWORD = os.environ.get('SMTP_PASSWORD', '')
SMTP_FROM_EMAIL = os.environ.get('SMTP_FROM_EMAIL', SMTP_USERNAME)


def _looks_like_email(contact: str) -> bool:
    """Caregiver.contact can hold either an email or a phone number."""
    return bool(contact) and '@' in contact


def send_caregiver_alert_email(caregiver, trigger_reason: str, risk_score: int, patient_id: str) -> bool:
    """
    Send a real alert email to a caregiver. Returns True only if the message
    was actually handed off to the SMTP server.

    This must never raise — it runs inline in the /api/scan request path, and
    a caregiver's mail server being down or misconfigured should not break a
    patient's scan result.
    """
    if not _looks_like_email(caregiver.contact):
        print(f'Skipping alert email for caregiver {caregiver.id}: contact "{caregiver.contact}" is not an email address')
        return False

    if not SMTP_USERNAME or not SMTP_PASSWORD:
        print(f'Gmail SMTP not configured (SMTP_USERNAME/SMTP_PASSWORD unset) — alert email to {caregiver.contact} not sent')
        return False

    subject = f'Sole Alert: {caregiver.name}, patient risk update'
    body = (
        f'Hi {caregiver.name},\n\n'
        f'This is an automated alert from Sole.\n\n'
        f'Reason: {trigger_reason}\n'
        f'Current risk score: {risk_score}\n'
        f'Patient ID: {patient_id}\n\n'
        f'Please check in with the patient or consult their care team if needed.\n'
    )

    msg = MIMEText(body)
    msg['Subject'] = subject
    msg['From'] = SMTP_FROM_EMAIL
    msg['To'] = caregiver.contact

    try:
        context = ssl.create_default_context()
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=10) as server:
            server.starttls(context=context)
            server.login(SMTP_USERNAME, SMTP_PASSWORD)
            server.sendmail(SMTP_FROM_EMAIL, [caregiver.contact], msg.as_string())
        return True
    except (smtplib.SMTPException, OSError) as e:
        print(f'Failed to send alert email to {caregiver.contact}: {e}')
        return False
