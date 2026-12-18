-- =============================================================
-- Migration 039: Auto-cleanup file_download_logs after 30 days
-- Keeps database storage clean and resets download counts fresh
-- =============================================================

CREATE OR REPLACE FUNCTION cleanup_old_file_download_logs(retention_days INTEGER DEFAULT 30)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  cutoff TIMESTAMPTZ := NOW() - (retention_days || ' days')::INTERVAL;
  affected_file_ids UUID[];
BEGIN
  -- Delete expired download logs and collect affected file IDs
  WITH deleted AS (
    DELETE FROM file_download_logs
    WHERE downloaded_at < cutoff
    RETURNING file_id
  )
  SELECT ARRAY_AGG(DISTINCT file_id) INTO affected_file_ids FROM deleted;

  -- Re-sync shared_files.download_count to remaining active logs (resets to 0 when all logs expire)
  IF affected_file_ids IS NOT NULL AND array_length(affected_file_ids, 1) > 0 THEN
    UPDATE shared_files sf
    SET download_count = (
      SELECT COUNT(*)::INTEGER
      FROM file_download_logs fdl
      WHERE fdl.file_id = sf.id
    )
    WHERE sf.id = ANY(affected_file_ids);
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION cleanup_old_file_download_logs(INTEGER) TO authenticated, service_role;

-- Schedule daily automatic cleanup via pg_cron if extension is enabled
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule('cleanup-old-download-logs-daily');
    PERFORM cron.schedule(
      'cleanup-old-download-logs-daily',
      '0 0 * * *',
      'SELECT cleanup_old_file_download_logs(30);'
    );
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    NULL;
END $$;

-- Execute initial cleanup
SELECT cleanup_old_file_download_logs(30);
