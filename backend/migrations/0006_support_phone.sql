-- Migration 0006: Set official platform support and WhatsApp phone number

UPDATE platform_settings
SET support_phone = '+213562341417',
    updated_at = '2026-12-18T00:00:00.000Z'
WHERE id = 'default';
