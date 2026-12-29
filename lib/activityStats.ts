import { supabase } from '@/lib/supabase';

// Totals across a user's logs, optionally for one activity or since a date.
export const getActivityStats = async (
  userId: string,
  { activityId, since }: { activityId?: string; since?: Date } = {}
) => {
  let query = supabase
    .from('activity_logs')
    .select('duration, distance', { count: 'exact' })
    .eq('user_id', userId);
  if (activityId) query = query.eq('activity_id', activityId);
  if (since) query = query.gte('date', since.toISOString());

  const { data, count, error } = await query;
  if (error) throw error;

  const totalDistance = data.reduce((sum, log) => sum + (log.distance || 0), 0);
  return {
    sessions: count ?? data.length,
    totalDuration: data.reduce((sum, log) => sum + (log.duration || 0), 0),
    totalDistance: Number(totalDistance.toFixed(2)),
  };
};
