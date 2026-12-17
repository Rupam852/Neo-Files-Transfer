-- Migration 036: Add Starred files, File Tags, Download Page Branding, and Download Webhook Notifications

ALTER TABLE public.shared_files
  ADD COLUMN IF NOT EXISTS is_starred BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS file_tag TEXT,
  ADD COLUMN IF NOT EXISTS app_name TEXT,
  ADD COLUMN IF NOT EXISTS release_notes TEXT;

CREATE INDEX IF NOT EXISTS idx_shared_files_starred
  ON public.shared_files (user_id, is_starred)
  WHERE is_starred = true AND deleted_at IS NULL;

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS download_webhook_url TEXT,
  ADD COLUMN IF NOT EXISTS telegram_bot_token TEXT,
  ADD COLUMN IF NOT EXISTS telegram_chat_id TEXT,
  ADD COLUMN IF NOT EXISTS notify_on_download BOOLEAN NOT NULL DEFAULT false;
