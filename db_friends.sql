-- Accepts a friend request in one step, so it can't get stuck halfway, and stops
-- people from editing requests to become friends with someone who didn't ask.
-- Safe to run more than once. Runs as one transaction: if any step fails, nothing changes.
BEGIN;

CREATE OR REPLACE FUNCTION public.accept_friend_request(request_id public.friend_requests.id%TYPE)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  me UUID := auth.uid();
  request public.friend_requests%ROWTYPE;
BEGIN
  -- Only the person who received a pending request can accept it
  SELECT * INTO request FROM public.friend_requests r
  WHERE r.id = accept_friend_request.request_id
    AND r.receiver_id = me AND r.status = 'pending'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found';
  END IF;

  -- The friendship may already exist if an earlier attempt failed halfway
  IF NOT EXISTS (
    SELECT 1 FROM public.friendships f
    WHERE (f.user1_id = request.sender_id AND f.user2_id = me)
       OR (f.user1_id = me AND f.user2_id = request.sender_id)
  ) THEN
    INSERT INTO public.friendships (user1_id, user2_id, created_at)
    VALUES (request.sender_id, me, NOW());
  END IF;

  -- Also settle a request going the other way, if both people sent one
  UPDATE public.friend_requests r SET status = 'accepted'
  WHERE r.status = 'pending'
    AND ((r.sender_id = request.sender_id AND r.receiver_id = me)
      OR (r.sender_id = me AND r.receiver_id = request.sender_id));
END;
$$;

REVOKE EXECUTE ON FUNCTION public.accept_friend_request FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_friend_request TO authenticated;

-- The person who received a pending request can decline it, and nothing else.
-- Accepting only happens through the function above.
REVOKE UPDATE ON public.friend_requests FROM anon, authenticated;
GRANT UPDATE (status) ON public.friend_requests TO authenticated;

DROP POLICY IF EXISTS "answer requests" ON public.friend_requests;
CREATE POLICY "answer requests" ON public.friend_requests
  FOR UPDATE TO authenticated
  USING (receiver_id = (SELECT auth.uid()) AND status = 'pending')
  WITH CHECK (receiver_id = (SELECT auth.uid()) AND status = 'rejected');

DROP POLICY IF EXISTS "accept a request" ON public.friendships;

ALTER TABLE public.friend_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;

-- Tell the Supabase API about the new function
NOTIFY pgrst, 'reload schema';

COMMIT;
