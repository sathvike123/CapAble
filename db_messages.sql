-- Private one-to-one messages between friends, plus blocking and reporting.
-- Safe to run more than once. Runs as one transaction: if any step fails, nothing changes.
-- To review reports, open the reports table in the Supabase Table Editor.
BEGIN;

-- Each pair of people has one conversation, with the smaller id always stored first
CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user1_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user2_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_at TIMESTAMPTZ,
  user1_read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user2_read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (user1_id < user2_id),
  UNIQUE (user1_id, user2_id)
);
CREATE INDEX IF NOT EXISTS conversations_user2_idx ON public.conversations (user2_id);

CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(content) <= 2000 AND content ~ '\S'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_conversation_idx ON public.messages (conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS messages_sender_idx ON public.messages (sender_id);

CREATE TABLE IF NOT EXISTS public.blocks (
  blocker_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX IF NOT EXISTS blocks_blocked_idx ON public.blocks (blocked_id);

-- Keeps its own copy of the messages, in case someone deletes their account
CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reported_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  messages JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY; -- no rules: the app can't read reports

-- Everything not granted here only happens through the functions below.
-- The sender and time of a message are always filled in by the database.
REVOKE ALL ON public.conversations, public.messages, public.blocks, public.reports FROM anon, authenticated;
GRANT SELECT (id, user1_id, user2_id, last_message_at) ON public.conversations TO authenticated;
GRANT SELECT, INSERT (conversation_id, content) ON public.messages TO authenticated;
GRANT SELECT, DELETE ON public.blocks TO authenticated;

-- Whether the signed-in person can message someone. It can't tell them they were
-- blocked, because blocking also ends the friendship.
CREATE OR REPLACE FUNCTION public.can_message(other_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.friendships f
    WHERE (f.user1_id = auth.uid() AND f.user2_id = other_user_id)
       OR (f.user2_id = auth.uid() AND f.user1_id = other_user_id)
  ) AND NOT EXISTS (
    SELECT 1 FROM public.blocks b
    WHERE (b.blocker_id = auth.uid() AND b.blocked_id = other_user_id)
       OR (b.blocked_id = auth.uid() AND b.blocker_id = other_user_id)
  );
$$;

DROP POLICY IF EXISTS "read own conversations" ON public.conversations;
CREATE POLICY "read own conversations" ON public.conversations
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IN (user1_id, user2_id));

DROP POLICY IF EXISTS "read messages in own conversations" ON public.messages;
CREATE POLICY "read messages in own conversations" ON public.messages
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = messages.conversation_id AND (SELECT auth.uid()) IN (c.user1_id, c.user2_id)
  ));

DROP POLICY IF EXISTS "send messages to friends" ON public.messages;
CREATE POLICY "send messages to friends" ON public.messages
  FOR INSERT TO authenticated
  WITH CHECK (sender_id = (SELECT auth.uid()) AND EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = messages.conversation_id
      AND (SELECT auth.uid()) IN (c.user1_id, c.user2_id)
      AND public.can_message(CASE WHEN c.user1_id = (SELECT auth.uid()) THEN c.user2_id ELSE c.user1_id END)
  ));

DROP POLICY IF EXISTS "read own blocks" ON public.blocks;
CREATE POLICY "read own blocks" ON public.blocks
  FOR SELECT TO authenticated USING (blocker_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "remove own blocks" ON public.blocks;
CREATE POLICY "remove own blocks" ON public.blocks
  FOR DELETE TO authenticated USING (blocker_id = (SELECT auth.uid()));

-- Sending a message moves its conversation to the top, and means the sender has read it
CREATE OR REPLACE FUNCTION public.update_conversation_on_message()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  UPDATE public.conversations c SET
    last_message_at = GREATEST(c.last_message_at, NEW.created_at),
    user1_read_at = CASE WHEN c.user1_id = NEW.sender_id THEN GREATEST(c.user1_read_at, NEW.created_at) ELSE c.user1_read_at END,
    user2_read_at = CASE WHEN c.user2_id = NEW.sender_id THEN GREATEST(c.user2_read_at, NEW.created_at) ELSE c.user2_read_at END
  WHERE c.id = NEW.conversation_id;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS update_conversation_on_message ON public.messages;
CREATE TRIGGER update_conversation_on_message AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.update_conversation_on_message();

-- Finds the conversation with someone, or starts one if they're a friend
CREATE OR REPLACE FUNCTION public.open_conversation(other_user_id UUID)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  first_id UUID := LEAST(auth.uid(), other_user_id);
  second_id UUID := GREATEST(auth.uid(), other_user_id);
  found_id UUID;
BEGIN
  SELECT c.id INTO found_id FROM public.conversations c
  WHERE c.user1_id = first_id AND c.user2_id = second_id;
  IF found_id IS NOT NULL THEN RETURN found_id; END IF;

  IF NOT public.can_message(other_user_id) THEN
    RAISE EXCEPTION 'not_friends';
  END IF;

  INSERT INTO public.conversations (user1_id, user2_id) VALUES (first_id, second_id)
  ON CONFLICT (user1_id, user2_id) DO NOTHING;
  SELECT c.id INTO found_id FROM public.conversations c
  WHERE c.user1_id = first_id AND c.user2_id = second_id;
  RETURN found_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_conversation_read(conversation_id UUID)
RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  UPDATE public.conversations c SET
    user1_read_at = CASE WHEN c.user1_id = auth.uid() THEN now() ELSE c.user1_read_at END,
    user2_read_at = CASE WHEN c.user2_id = auth.uid() THEN now() ELSE c.user2_read_at END
  WHERE c.id = mark_conversation_read.conversation_id AND auth.uid() IN (c.user1_id, c.user2_id);
$$;

-- The signed-in person's conversations, newest first, leaving out anyone they blocked
CREATE OR REPLACE FUNCTION public.get_inbox()
RETURNS TABLE (
  conversation_id UUID,
  other_user_id UUID,
  name TEXT,
  avatar_url TEXT,
  last_message TEXT,
  last_message_is_mine BOOLEAN,
  last_message_at TIMESTAMPTZ,
  unread_count BIGINT
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT c.id, p.id, p.name::text, p.avatar_url, latest.content,
         latest.sender_id = auth.uid(), latest.created_at,
         (SELECT count(*) FROM public.messages m
          WHERE m.conversation_id = c.id AND m.sender_id <> auth.uid()
            AND m.created_at > CASE WHEN c.user1_id = auth.uid() THEN c.user1_read_at ELSE c.user2_read_at END)
  FROM public.conversations c
  JOIN public.profiles p ON p.id = CASE WHEN c.user1_id = auth.uid() THEN c.user2_id ELSE c.user1_id END
  CROSS JOIN LATERAL (
    SELECT m.content, m.sender_id, m.created_at FROM public.messages m
    WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1
  ) latest
  WHERE auth.uid() IN (c.user1_id, c.user2_id)
    AND NOT EXISTS (SELECT 1 FROM public.blocks b WHERE b.blocker_id = auth.uid() AND b.blocked_id = p.id)
  ORDER BY latest.created_at DESC;
$$;

-- Blocks someone, ends the friendship and clears requests, all together
CREATE OR REPLACE FUNCTION public.block_user(other_user_id UUID)
RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  INSERT INTO public.blocks (blocker_id, blocked_id) VALUES (auth.uid(), other_user_id)
  ON CONFLICT DO NOTHING;
  DELETE FROM public.friendships f
  WHERE (f.user1_id = auth.uid() AND f.user2_id = other_user_id)
     OR (f.user2_id = auth.uid() AND f.user1_id = other_user_id);
  DELETE FROM public.friend_requests r
  WHERE (r.sender_id = auth.uid() AND r.receiver_id = other_user_id)
     OR (r.receiver_id = auth.uid() AND r.sender_id = other_user_id);
$$;

-- Stops friend requests in either direction while a block is in place
CREATE OR REPLACE FUNCTION public.refuse_blocked_friend_request()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.blocks b
    WHERE (b.blocker_id = NEW.sender_id AND b.blocked_id = NEW.receiver_id)
       OR (b.blocker_id = NEW.receiver_id AND b.blocked_id = NEW.sender_id)
  ) THEN
    RAISE EXCEPTION 'request_not_allowed';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS refuse_blocked_friend_request ON public.friend_requests;
CREATE TRIGGER refuse_blocked_friend_request BEFORE INSERT OR UPDATE ON public.friend_requests
  FOR EACH ROW EXECUTE FUNCTION public.refuse_blocked_friend_request();

-- Reports the other person in a conversation, with a copy of the last 50 messages
CREATE OR REPLACE FUNCTION public.report_conversation(conversation_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.reports (reporter_id, reported_id, messages)
  SELECT auth.uid(), CASE WHEN c.user1_id = auth.uid() THEN c.user2_id ELSE c.user1_id END,
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'sender_id', m.sender_id, 'content', m.content, 'created_at', m.created_at
      ) ORDER BY m.created_at)
      FROM (SELECT * FROM public.messages r
            WHERE r.conversation_id = c.id ORDER BY r.created_at DESC LIMIT 50) m
    ), '[]'::jsonb)
  FROM public.conversations c
  WHERE c.id = report_conversation.conversation_id AND auth.uid() IN (c.user1_id, c.user2_id);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'conversation_not_found';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.can_message, public.open_conversation, public.mark_conversation_read,
  public.get_inbox, public.block_user, public.report_conversation,
  public.update_conversation_on_message, public.refuse_blocked_friend_request FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_message, public.open_conversation, public.mark_conversation_read,
  public.get_inbox, public.block_user, public.report_conversation TO authenticated;

-- Send new messages to open apps straight away. The rules above still decide who gets them.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                 WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;
END $$;

-- Tell the Supabase API about the new tables and functions
NOTIFY pgrst, 'reload schema';

COMMIT;
