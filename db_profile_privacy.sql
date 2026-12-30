-- Moves private details out of profiles, which every signed-in user can read:
--   profile_details: age and gender, visible to the person and their friends
--   profile_private: disability, visible only to the person
-- Safe to run more than once. Runs as one transaction: if any step fails, nothing changes.
-- The old columns stay until db_profile_privacy_cleanup.sql removes them.
BEGIN;

-- Create the tables and copy the existing details. Skipped once the old columns are gone.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'age'
  ) THEN
    -- Copying the structure this way keeps the original column types
    CREATE TABLE IF NOT EXISTS public.profile_details AS
      SELECT id, age, gender FROM public.profiles WITH NO DATA;
    CREATE TABLE IF NOT EXISTS public.profile_private AS
      SELECT id, disability FROM public.profiles WITH NO DATA;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                   WHERE conrelid = 'public.profile_details'::regclass AND contype = 'p') THEN
      ALTER TABLE public.profile_details
        ADD PRIMARY KEY (id),
        ADD FOREIGN KEY (id) REFERENCES public.profiles(id) ON DELETE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                   WHERE conrelid = 'public.profile_private'::regclass AND contype = 'p') THEN
      ALTER TABLE public.profile_private
        ADD PRIMARY KEY (id),
        ADD FOREIGN KEY (id) REFERENCES public.profiles(id) ON DELETE CASCADE;
    END IF;

    INSERT INTO public.profile_details (id, age, gender)
      SELECT p.id, p.age, p.gender FROM public.profiles p
      WHERE p.age IS NOT NULL OR p.gender IS NOT NULL
      ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.profile_private (id, disability)
      SELECT p.id, p.disability FROM public.profiles p
      WHERE p.disability IS NOT NULL
      ON CONFLICT (id) DO NOTHING;

    -- New profiles no longer fill these in
    ALTER TABLE public.profiles
      ALTER COLUMN age DROP NOT NULL,
      ALTER COLUMN gender DROP NOT NULL,
      ALTER COLUMN disability DROP NOT NULL;
  END IF;
END $$;

ALTER TABLE public.profile_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profile_private ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.profile_details, public.profile_private FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.profile_details, public.profile_private TO authenticated;

DROP POLICY IF EXISTS "read own or friends' details" ON public.profile_details;
CREATE POLICY "read own or friends' details" ON public.profile_details
  FOR SELECT TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.friendships f
      WHERE (f.user1_id = (SELECT auth.uid()) AND f.user2_id = profile_details.id)
         OR (f.user2_id = (SELECT auth.uid()) AND f.user1_id = profile_details.id)
    )
  );

DROP POLICY IF EXISTS "add own details" ON public.profile_details;
CREATE POLICY "add own details" ON public.profile_details
  FOR INSERT TO authenticated WITH CHECK (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "change own details" ON public.profile_details;
CREATE POLICY "change own details" ON public.profile_details
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid())) WITH CHECK (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "read own private details" ON public.profile_private;
CREATE POLICY "read own private details" ON public.profile_private
  FOR SELECT TO authenticated USING (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "add own private details" ON public.profile_private;
CREATE POLICY "add own private details" ON public.profile_private
  FOR INSERT TO authenticated WITH CHECK (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "change own private details" ON public.profile_private;
CREATE POLICY "change own private details" ON public.profile_private
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid())) WITH CHECK (id = (SELECT auth.uid()));

-- Saves a new profile and its details together, so sign-up can't get stuck halfway
CREATE OR REPLACE FUNCTION public.create_profile(
  name public.profiles.name%TYPE,
  age public.profile_details.age%TYPE,
  gender public.profile_details.gender%TYPE
)
RETURNS VOID
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$
  INSERT INTO public.profiles (id, name) VALUES (auth.uid(), create_profile.name);
  INSERT INTO public.profile_details (id, age, gender)
    VALUES (auth.uid(), create_profile.age, create_profile.gender);
$$;

REVOKE EXECUTE ON FUNCTION public.create_profile FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_profile TO authenticated;

-- Tell the Supabase API about the new tables and function
NOTIFY pgrst, 'reload schema';

COMMIT;
