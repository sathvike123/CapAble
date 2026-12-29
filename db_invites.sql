-- Closes two gaps in the friend_invites rules that could expose private events.
-- Safe to run more than once. Runs as one transaction: if any step fails, nothing changes.
BEGIN;

-- True if the signed-in user created the event. SECURITY DEFINER avoids an
-- endless loop: the community_events rules themselves look at friend_invites.
CREATE OR REPLACE FUNCTION public.is_event_creator(target_event_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.community_events e
    WHERE e.id = target_event_id AND e.created_by = (SELECT auth.uid())
  );
$$;
REVOKE EXECUTE ON FUNCTION public.is_event_creator(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_event_creator(UUID) TO authenticated;

ALTER TABLE public.friend_invites ENABLE ROW LEVEL SECURITY;

-- Only an event's creator can send invites to it. Invites with no event
-- (such as those sent from an activity log) still work.
DROP POLICY IF EXISTS "send invites" ON public.friend_invites;
CREATE POLICY "send invites" ON public.friend_invites
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = (SELECT auth.uid())
    AND (event_id IS NULL OR public.is_event_creator(event_id))
  );

-- People can answer an invite, but not change which event or people it is for.
-- The existing "answer invites" policy still limits this to the receiver.
REVOKE UPDATE ON public.friend_invites FROM anon, authenticated;
GRANT UPDATE (status, updated_at) ON public.friend_invites TO authenticated;

COMMIT;
