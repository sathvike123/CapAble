import { supabase } from '@/lib/supabase';

export type Friendship =
  | { status: 'self' | 'not_friends' | 'friends' | 'blocked' }
  | { status: 'sent' | 'received'; requestId: string };

const getMyId = async () => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  return user.id;
};

export const getFriendship = async (userId: string): Promise<Friendship> => {
  const me = await getMyId();
  if (userId === me) return { status: 'self' };

  const [friendships, requests, blocks] = await Promise.all([
    supabase
      .from('friendships')
      .select('user1_id')
      .or(`and(user1_id.eq.${me},user2_id.eq.${userId}),and(user1_id.eq.${userId},user2_id.eq.${me})`),
    supabase
      .from('friend_requests')
      .select('id, sender_id')
      .eq('status', 'pending')
      .or(`and(sender_id.eq.${me},receiver_id.eq.${userId}),and(sender_id.eq.${userId},receiver_id.eq.${me})`),
    // People can only see blocks they made themselves
    supabase.from('blocks').select('blocked_id').eq('blocked_id', userId),
  ]);
  if (friendships.error) throw friendships.error;
  if (requests.error) throw requests.error;
  if (blocks.error) throw blocks.error;

  if (blocks.data.length > 0) return { status: 'blocked' };

  if (friendships.data.length > 0) return { status: 'friends' };

  // If both people sent a request, show the one that can be accepted
  const received = requests.data.find(request => request.sender_id === userId);
  if (received) return { status: 'received', requestId: received.id };
  if (requests.data.length > 0) return { status: 'sent', requestId: requests.data[0].id };
  return { status: 'not_friends' };
};

export const sendFriendRequest = async (userId: string) => {
  const { error } = await supabase.rpc('send_friend_request', {
    sender: await getMyId(),
    receiver: userId,
  });
  if (error) throw error;
};

export const acceptFriendRequest = async (requestId: string) => {
  const { error } = await supabase.rpc('accept_friend_request', { request_id: requestId });
  if (error) throw error;
};

// Supabase reports success even when no row matched, so the next two ask for
// the changed rows back and treat an empty result as a failure.
export const declineFriendRequest = async (requestId: string) => {
  const { data, error } = await supabase
    .from('friend_requests')
    .update({ status: 'rejected' })
    .match({ id: requestId, receiver_id: await getMyId(), status: 'pending' })
    .select('id');
  if (error) throw error;
  if (data.length === 0) throw new Error('Friend request was not declined');
};

export const cancelFriendRequest = async (requestId: string) => {
  const { data, error } = await supabase
    .from('friend_requests')
    .delete()
    .match({ id: requestId, sender_id: await getMyId(), status: 'pending' })
    .select('id');
  if (error) throw error;
  if (data.length === 0) throw new Error('Friend request was not cancelled');
};
