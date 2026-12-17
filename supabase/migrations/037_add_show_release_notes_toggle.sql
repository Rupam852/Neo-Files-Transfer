-- Migration 037: Per-file toggle to show/hide Release Notes / Changelog on Download Page (default OFF)

ALTER TABLE public.shared_files
  ADD COLUMN IF NOT EXISTS show_release_notes BOOLEAN NOT NULL DEFAULT false;
