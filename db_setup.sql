-- Safe to run more than once. Runs as one transaction: if any step fails, nothing changes.
BEGIN;

-- Create posts table
CREATE TABLE IF NOT EXISTS posts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  image_url TEXT,
  activity_id UUID REFERENCES activities(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  likes_count INTEGER DEFAULT 0,
  comments_count INTEGER DEFAULT 0
);

-- Create comments table
CREATE TABLE IF NOT EXISTS comments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create post_participants table (for tagging friends in posts)
CREATE TABLE IF NOT EXISTS post_participants (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(post_id, user_id)
);

-- Create post_likes table
CREATE TABLE IF NOT EXISTS post_likes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(post_id, user_id)
);

-- The feed and comments screens load each author's name and avatar by joining
-- user_id to profiles. Tables created by an earlier version of this script point
-- user_id at auth.users, which the API can't join, so re-point them here.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;

DO $$
DECLARE
  tbl TEXT;
  old_fk RECORD;
  missing BIGINT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['posts', 'comments', 'post_participants', 'post_likes'] LOOP
    -- Stop with a clear message rather than deleting anyone's data
    EXECUTE format(
      'SELECT count(*) FROM %I t WHERE NOT EXISTS (SELECT 1 FROM profiles p WHERE p.id = t.user_id)', tbl
    ) INTO missing;
    IF missing > 0 THEN
      RAISE EXCEPTION '% row(s) in % belong to users with no profile. Create those profiles or remove the rows, then run this again.', missing, tbl;
    END IF;

    -- Drop any foreign key on user_id that points somewhere other than profiles
    FOR old_fk IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attname = 'user_id'
      WHERE c.contype = 'f' AND c.conrelid = tbl::regclass
        AND c.conkey = ARRAY[a.attnum] AND c.confrelid <> 'profiles'::regclass
    LOOP
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', tbl, old_fk.conname);
    END LOOP;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attname = 'user_id'
      WHERE c.contype = 'f' AND c.conrelid = tbl::regclass
        AND c.conkey = ARRAY[a.attnum] AND c.confrelid = 'profiles'::regclass
    ) THEN
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE',
        tbl, tbl || '_user_id_fkey'
      );
    END IF;
  END LOOP;
END;
$$;

-- Keep likes_count / comments_count in sync with triggers.
-- These replace the old increment_/decrement_ functions, which any client could
-- call directly to change the counts on any post.
DROP FUNCTION IF EXISTS increment_comments_count(UUID);
DROP FUNCTION IF EXISTS increment_likes_count(UUID);
DROP FUNCTION IF EXISTS decrement_likes_count(UUID);

-- SECURITY DEFINER lets the triggers update posts owned by other users.
CREATE OR REPLACE FUNCTION public.sync_comments_count()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.posts SET comments_count = COALESCE(comments_count, 0) + 1
    WHERE id = NEW.post_id;
  ELSE
    UPDATE public.posts SET comments_count = GREATEST(COALESCE(comments_count, 0) - 1, 0)
    WHERE id = OLD.post_id;
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_likes_count()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.posts SET likes_count = COALESCE(likes_count, 0) + 1
    WHERE id = NEW.post_id;
  ELSE
    UPDATE public.posts SET likes_count = GREATEST(COALESCE(likes_count, 0) - 1, 0)
    WHERE id = OLD.post_id;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS comments_count_trigger ON comments;
CREATE TRIGGER comments_count_trigger
  AFTER INSERT OR DELETE ON comments
  FOR EACH ROW EXECUTE FUNCTION public.sync_comments_count();

DROP TRIGGER IF EXISTS likes_count_trigger ON post_likes;
CREATE TRIGGER likes_count_trigger
  AFTER INSERT OR DELETE ON post_likes
  FOR EACH ROW EXECUTE FUNCTION public.sync_likes_count();

-- Row-level security: without this, anyone holding the app's public key can
-- read and change every row. Signed-out users get no access at all.
ALTER TABLE posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE post_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE post_likes ENABLE ROW LEVEL SECURITY;

-- Only these columns can be edited after creation (not counts or ownership).
REVOKE UPDATE ON posts, comments, post_participants, post_likes FROM anon, authenticated;
GRANT UPDATE (content, image_url, activity_id) ON posts TO authenticated;
GRANT UPDATE (content) ON comments TO authenticated;

-- posts: signed-in users can read all; authors manage their own
DROP POLICY IF EXISTS "posts_select" ON posts;
CREATE POLICY "posts_select" ON posts
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "posts_insert_own" ON posts;
CREATE POLICY "posts_insert_own" ON posts
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND likes_count = 0 AND comments_count = 0);
DROP POLICY IF EXISTS "posts_update_own" ON posts;
CREATE POLICY "posts_update_own" ON posts
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "posts_delete_own" ON posts;
CREATE POLICY "posts_delete_own" ON posts
  FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

-- comments: signed-in users can read all; authors manage their own
DROP POLICY IF EXISTS "comments_select" ON comments;
CREATE POLICY "comments_select" ON comments
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "comments_insert_own" ON comments;
CREATE POLICY "comments_insert_own" ON comments
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "comments_update_own" ON comments;
CREATE POLICY "comments_update_own" ON comments
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "comments_delete_own" ON comments;
CREATE POLICY "comments_delete_own" ON comments
  FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

-- post_participants: only the post's author can tag people;
-- the author or the tagged person can remove a tag
DROP POLICY IF EXISTS "post_participants_select" ON post_participants;
CREATE POLICY "post_participants_select" ON post_participants
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "post_participants_insert_author" ON post_participants;
CREATE POLICY "post_participants_insert_author" ON post_participants
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM posts p
    WHERE p.id = post_participants.post_id AND p.user_id = (SELECT auth.uid())
  ));
DROP POLICY IF EXISTS "post_participants_delete" ON post_participants;
CREATE POLICY "post_participants_delete" ON post_participants
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) OR EXISTS (
    SELECT 1 FROM posts p
    WHERE p.id = post_participants.post_id AND p.user_id = (SELECT auth.uid())
  ));

-- post_likes: users can only add and remove their own likes
DROP POLICY IF EXISTS "post_likes_select" ON post_likes;
CREATE POLICY "post_likes_select" ON post_likes
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "post_likes_insert_own" ON post_likes;
CREATE POLICY "post_likes_insert_own" ON post_likes
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "post_likes_delete_own" ON post_likes;
CREATE POLICY "post_likes_delete_own" ON post_likes
  FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

-- Tell the Supabase API to pick up the new relationships
NOTIFY pgrst, 'reload schema';

COMMIT;

-- Create storage bucket for post images
-- Note: This would be done in the Supabase dashboard or via API
