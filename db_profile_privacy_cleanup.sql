-- Removes age, gender and disability from profiles, where every signed-in user can read them.
-- THIS CAN'T BE UNDONE. Run it only after db_profile_privacy.sql, and after checking that
-- the updated app works.
-- Safe to run more than once. Runs as one transaction: if any step fails, nothing changes.
BEGIN;

-- Copy anything added since the first script ran, for example by an older copy of the app
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'age'
  ) THEN
    INSERT INTO public.profile_details (id, age, gender)
      SELECT p.id, p.age, p.gender FROM public.profiles p
      WHERE p.age IS NOT NULL OR p.gender IS NOT NULL
      ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.profile_private (id, disability)
      SELECT p.id, p.disability FROM public.profiles p
      WHERE p.disability IS NOT NULL
      ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

ALTER TABLE public.profiles
  DROP COLUMN IF EXISTS age,
  DROP COLUMN IF EXISTS gender,
  DROP COLUMN IF EXISTS disability;

-- Tell the Supabase API the columns are gone
NOTIFY pgrst, 'reload schema';

COMMIT;
