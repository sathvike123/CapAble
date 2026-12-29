-- Lets people permanently delete their own account and data from inside the app.
-- Safe to run more than once. Runs as one transaction: if any step fails, nothing changes.
BEGIN;

-- Activities other people have used are kept, without a creator
ALTER TABLE public.activities ALTER COLUMN created_by DROP NOT NULL;

-- Everything here happens together: if any step fails, nothing is deleted.
CREATE OR REPLACE FUNCTION public.delete_account()
RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  DELETE FROM public.friend_invites i
  WHERE i.sender_id = auth.uid() OR i.receiver_id = auth.uid()
     OR i.event_id IN (SELECT e.id FROM public.community_events e WHERE e.created_by = auth.uid())
     OR i.activity_log_id IN (SELECT l.id FROM public.activity_logs l WHERE l.user_id = auth.uid());

  DELETE FROM public.event_participants p
  WHERE p.user_id = auth.uid()
     OR p.event_id IN (SELECT e.id FROM public.community_events e WHERE e.created_by = auth.uid());
  DELETE FROM public.community_events WHERE created_by = auth.uid();
  DELETE FROM public.activity_logs WHERE user_id = auth.uid();

  DELETE FROM public.friendships WHERE user1_id = auth.uid() OR user2_id = auth.uid();
  DELETE FROM public.friend_requests WHERE sender_id = auth.uid() OR receiver_id = auth.uid();

  -- Triggers keep the like and comment counts on other people's posts right
  DELETE FROM public.post_likes WHERE user_id = auth.uid();
  DELETE FROM public.comments WHERE user_id = auth.uid();
  DELETE FROM public.post_participants WHERE user_id = auth.uid();
  DELETE FROM public.posts WHERE user_id = auth.uid();

  DELETE FROM public.activities a
  WHERE a.created_by = auth.uid()
    AND NOT EXISTS (SELECT 1 FROM public.activity_logs l WHERE l.activity_id = a.id)
    AND NOT EXISTS (SELECT 1 FROM public.community_events e WHERE e.activity_id = a.id)
    AND NOT EXISTS (SELECT 1 FROM public.posts p WHERE p.activity_id = a.id);
  UPDATE public.activities SET created_by = NULL WHERE created_by = auth.uid();

  DELETE FROM public.profiles WHERE id = auth.uid();
  DELETE FROM auth.users WHERE id = auth.uid();
$$;

REVOKE EXECUTE ON FUNCTION public.delete_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_account() TO authenticated;

-- Photos can only be deleted through the storage API, so the app does that first.
-- It needs to be able to list and delete files in the user's own folder.
DROP POLICY IF EXISTS "list own post images" ON storage.objects;
CREATE POLICY "list own post images" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'post-images' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

DROP POLICY IF EXISTS "delete own post images" ON storage.objects;
CREATE POLICY "delete own post images" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'post-images' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

-- Tell the Supabase API about the new function
NOTIFY pgrst, 'reload schema';

COMMIT;
