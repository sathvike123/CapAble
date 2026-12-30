import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
}

export interface InboxItem {
  conversation_id: string;
  other_user_id: string;
  name: string;
  avatar_url: string | null;
  last_message: string;
  last_message_is_mine: boolean;
  last_message_at: string;
  unread_count: number;
}

export const MESSAGE_PAGE_SIZE = 50;
export const MAX_MESSAGE_LENGTH = 2000;

export const getInbox = async (): Promise<InboxItem[]> => {
  const { data, error } = await supabase.rpc('get_inbox');
  if (error) throw error;
  return data;
};

export const openConversation = async (userId: string): Promise<string> => {
  const { data, error } = await supabase.rpc('open_conversation', { other_user_id: userId });
  if (error) throw error;
  return data;
};

// Returns the newest page of messages, or the page before a given time, oldest first
export const getMessages = async (conversationId: string, before?: string): Promise<Message[]> => {
  let query = supabase
    .from('messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(MESSAGE_PAGE_SIZE);
  if (before) query = query.lt('created_at', before);

  const { data, error } = await query;
  if (error) throw error;
  return data.reverse();
};

export const sendMessage = async (conversationId: string, content: string): Promise<Message> => {
  const { data, error } = await supabase
    .from('messages')
    .insert({ conversation_id: conversationId, content })
    .select()
    .single();
  if (error) throw error;
  return data;
};

export const markConversationRead = async (conversationId: string) => {
  const { error } = await supabase.rpc('mark_conversation_read', { conversation_id: conversationId });
  if (error) throw error;
};

export const blockUser = async (userId: string) => {
  const { error } = await supabase.rpc('block_user', { other_user_id: userId });
  if (error) throw error;
};

export const unblockUser = async (userId: string) => {
  // The database only lets people remove their own blocks
  const { error } = await supabase.from('blocks').delete().eq('blocked_id', userId);
  if (error) throw error;
};

export const reportConversation = async (conversationId: string) => {
  const { error } = await supabase.rpc('report_conversation', { conversation_id: conversationId });
  if (error) throw error;
};

// Calls onMessage for each new message as it's sent, in one conversation or in all of them.
// onConnected runs on every connection, including after a dropped one, so the caller can
// load anything it missed. Returns a function that stops listening.
export const subscribeToMessages = (
  conversationId: string | null,
  onMessage: (message: Message) => void,
  onConnected: () => void,
) => {
  let stopped = false;
  let channel: RealtimeChannel | null = null;

  const start = async () => {
    // Live updates need the person's sign-in, or the database won't send them anything
    await supabase.realtime.setAuth();
    if (stopped) return;

    channel = supabase
      .channel(`messages-${conversationId ?? 'all'}-${Date.now()}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: conversationId ? `conversation_id=eq.${conversationId}` : undefined,
        },
        payload => onMessage(payload.new as Message),
      )
      .subscribe((status, error) => {
        if (stopped) return;
        if (status === 'SUBSCRIBED') onConnected();
        else if (error) console.error('Live messages error:', error);
      });
  };
  start().catch(error => console.error('Live messages error:', error));

  return () => {
    stopped = true;
    if (channel) supabase.removeChannel(channel);
  };
};

// Adds messages to a list, skipping repeats
export const mergeMessages = (current: Message[], added: Message[]) => {
  const known = new Set(current.map(message => message.id));
  return [...current, ...added.filter(message => !known.has(message.id))]
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
};

export const formatMessageTime = (createdAt: string) => {
  const date = new Date(createdAt);
  const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === new Date().toDateString()) return time;
  return `${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${time}`;
};
