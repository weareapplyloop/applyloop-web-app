-- Add configurable max concurrent client profiles allowed in the Workshop at once
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS max_concurrent_workshop_profiles integer NOT NULL DEFAULT 3
  CHECK (max_concurrent_workshop_profiles BETWEEN 1 AND 10);
