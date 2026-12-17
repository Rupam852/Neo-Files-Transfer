-- 035_add_b2_storage_nodes.sql
-- Multi-Bucket S3/Backblaze B2 Storage Pool + User-Owned Storage (BYOS)

-- 1. Storage Nodes Table (supports both per-user BYOS buckets and platform pool buckets)
CREATE TABLE IF NOT EXISTS public.storage_nodes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  is_platform_pool BOOLEAN NOT NULL DEFAULT false,
  provider TEXT NOT NULL DEFAULT 'b2',
  label TEXT NOT NULL DEFAULT 'Backblaze B2',
  endpoint TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT 'us-west-004',
  bucket_name TEXT NOT NULL,
  key_id TEXT NOT NULL,
  app_key TEXT NOT NULL,
  max_bytes BIGINT NOT NULL DEFAULT 10737418240, -- 10 GB default
  used_bytes BIGINT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  priority INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_storage_nodes_owner
  ON public.storage_nodes (owner_user_id, is_active);

CREATE INDEX IF NOT EXISTS idx_storage_nodes_pool
  ON public.storage_nodes (is_platform_pool, is_active, priority);

ALTER TABLE public.storage_nodes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own storage nodes" ON public.storage_nodes;
CREATE POLICY "Users can view their own storage nodes"
  ON public.storage_nodes FOR SELECT
  USING (auth.uid() = owner_user_id);

DROP POLICY IF EXISTS "Users can insert their own storage nodes" ON public.storage_nodes;
CREATE POLICY "Users can insert their own storage nodes"
  ON public.storage_nodes FOR INSERT
  WITH CHECK (auth.uid() = owner_user_id AND is_platform_pool = false);

DROP POLICY IF EXISTS "Users can update their own storage nodes" ON public.storage_nodes;
CREATE POLICY "Users can update their own storage nodes"
  ON public.storage_nodes FOR UPDATE
  USING (auth.uid() = owner_user_id AND is_platform_pool = false)
  WITH CHECK (auth.uid() = owner_user_id AND is_platform_pool = false);

DROP POLICY IF EXISTS "Users can delete their own storage nodes" ON public.storage_nodes;
CREATE POLICY "Users can delete their own storage nodes"
  ON public.storage_nodes FOR DELETE
  USING (auth.uid() = owner_user_id AND is_platform_pool = false);

-- 2. Extend shared_files for dual-storage ('gdrive' | 'b2')
ALTER TABLE public.shared_files
  ADD COLUMN IF NOT EXISTS storage_provider TEXT NOT NULL DEFAULT 'gdrive',
  ADD COLUMN IF NOT EXISTS storage_node_id UUID REFERENCES public.storage_nodes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS b2_object_key TEXT;

ALTER TABLE public.shared_files
  ALTER COLUMN google_drive_file_id DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_shared_files_storage_provider
  ON public.shared_files (user_id, storage_provider);

-- 3. Extend file_versions for dual-storage ('gdrive' | 'b2')
ALTER TABLE public.file_versions
  ADD COLUMN IF NOT EXISTS storage_provider TEXT NOT NULL DEFAULT 'gdrive',
  ADD COLUMN IF NOT EXISTS storage_node_id UUID REFERENCES public.storage_nodes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS b2_object_key TEXT;

ALTER TABLE public.file_versions
  ALTER COLUMN google_drive_file_id DROP NOT NULL;

-- 4. Atomic helper to adjust storage_nodes.used_bytes
CREATE OR REPLACE FUNCTION public.adjust_storage_node_usage(p_node_id UUID, p_delta BIGINT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE public.storage_nodes
  SET
    used_bytes = GREATEST(0, used_bytes + p_delta),
    updated_at = now()
  WHERE id = p_node_id;
END;
$$;
