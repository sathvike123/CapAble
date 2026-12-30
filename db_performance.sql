-- Speeds up the app's most common lookups, and adds up activity stats in the database.
-- Safe to run more than once. Runs as one transaction: if any step fails, nothing changes.
BEGIN;

-- Feed, comments and tags
CREATE INDEX IF NOT EXISTS posts_created_idx ON public.posts (created_at DESC);
CREATE INDEX IF NOT EXISTS posts_user_idx ON public.posts (user_id);
CREATE INDEX IF NOT EXISTS comments_post_idx ON public.comments (post_id, created_at);
CREATE INDEX IF NOT EXISTS comments_user_idx ON public.comments (user_id);
CREATE INDEX IF NOT EXISTS post_likes_user_idx ON public.post_likes (user_id);
CREATE INDEX IF NOT EXISTS post_participants_user_idx ON public.post_participants (user_id);

-- Activity history, friends, requests and upcoming events
CREATE INDEX IF NOT EXISTS activity_logs_user_date_idx ON public.activity_logs (user_id, date DESC);
CREATE INDEX IF NOT EXISTS friendships_user1_idx ON public.friendships (user1_id);
CREATE INDEX IF NOT EXISTS friendships_user2_idx ON public.friendships (user2_id);
CREATE INDEX IF NOT EXISTS friend_requests_sender_idx ON public.friend_requests (sender_id);
CREATE INDEX IF NOT EXISTS friend_requests_receiver_idx ON public.friend_requests (receiver_id);
CREATE INDEX IF NOT EXISTS community_events_date_idx ON public.community_events (date);
CREATE INDEX IF NOT EXISTS event_participants_user_idx ON public.event_participants (user_id);

-- Totals across the signed-in person's logs, optionally for one activity or since a date.
-- Adding up on the phone would miss logs, because the API returns at most 1,000 rows.
CREATE OR REPLACE FUNCTION public.get_activity_stats(
  only_activity public.activity_logs.activity_id%TYPE DEFAULT NULL,
  since TIMESTAMPTZ DEFAULT NULL
)
RETURNS TABLE (sessions BIGINT, total_duration NUMERIC, total_distance NUMERIC)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT count(*), COALESCE(sum(l.duration), 0)::numeric, round(COALESCE(sum(l.distance), 0)::numeric, 2)
  FROM public.activity_logs l
  WHERE l.user_id = (SELECT auth.uid())
    AND (only_activity IS NULL OR l.activity_id = only_activity)
    AND (since IS NULL OR l.date >= since);
$$;

REVOKE EXECUTE ON FUNCTION public.get_activity_stats FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_activity_stats TO authenticated;

-- Tell the Supabase API about the new function
NOTIFY pgrst, 'reload schema';

COMMIT;
