-- Stores who has joined each community event.
-- Safe to run more than once. Runs as one transaction: if any step fails, nothing changes.
BEGIN;

CREATE TABLE IF NOT EXISTS public.event_participants (
  event_id UUID NOT NULL REFERENCES public.community_events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  PRIMARY KEY (event_id, user_id)
);

-- Refuse joins once an event is full. Locking the event row stops two people
-- from taking the last place at the same moment.
CREATE OR REPLACE FUNCTION public.check_event_capacity()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  capacity INTEGER;
BEGIN
  SELECT max_participants INTO capacity
  FROM public.community_events WHERE id = NEW.event_id FOR UPDATE;

  IF capacity IS NOT NULL AND
     (SELECT count(*) FROM public.event_participants WHERE event_id = NEW.event_id) >= capacity THEN
    RAISE EXCEPTION 'event_full';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS event_capacity_trigger ON public.event_participants;
CREATE TRIGGER event_capacity_trigger
  BEFORE INSERT ON public.event_participants
  FOR EACH ROW EXECUTE FUNCTION public.check_event_capacity();

-- Signed-in users can see who joined events they can see, and can only add or
-- remove themselves.
ALTER TABLE public.event_participants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_participants FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.event_participants TO authenticated;

DROP POLICY IF EXISTS "event_participants_select" ON public.event_participants;
CREATE POLICY "event_participants_select" ON public.event_participants
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.community_events e WHERE e.id = event_id));

DROP POLICY IF EXISTS "event_participants_insert_own" ON public.event_participants;
CREATE POLICY "event_participants_insert_own" ON public.event_participants
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.community_events e WHERE e.id = event_id)
  );

DROP POLICY IF EXISTS "event_participants_delete_own" ON public.event_participants;
CREATE POLICY "event_participants_delete_own" ON public.event_participants
  FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

-- Tell the Supabase API about the new table
NOTIFY pgrst, 'reload schema';

COMMIT;
