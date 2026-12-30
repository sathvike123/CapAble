import { supabase } from '@/lib/supabase';

// Totals across the signed-in person's logs, optionally for one activity or since a date.
export const getActivityStats = async (
  { activityId, since }: { activityId?: string; since?: Date } = {}
) => {
  const { data, error } = await supabase
    .rpc('get_activity_stats', {
      only_activity: activityId ?? null,
      since: since?.toISOString() ?? null,
    })
    .single<{ sessions: number; total_duration: number; total_distance: number }>();
  if (error) throw error;

  return {
    sessions: data.sessions,
    totalDuration: data.total_duration,
    totalDistance: data.total_distance,
  };
};
