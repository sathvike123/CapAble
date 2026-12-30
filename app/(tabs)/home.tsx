import React, { useState, useCallback } from 'react';
import { View, Text, ScrollView, StyleSheet, Pressable, Dimensions, TouchableOpacity } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@/components/Icons';
import { useRouter, useFocusEffect, Tabs } from 'expo-router';
import { startOfWeek } from 'date-fns';
import { supabase } from '@/lib/supabase';
import { getActivityStats } from '@/lib/activityStats';
import { describeCount, describeEvent } from '@/lib/accessibility';
import InboxButton from '@/components/InboxButton';
import { getInbox, subscribeToMessages } from '@/lib/messages';

interface Event {
  id: string;
  title: string;
  location: string;
  date: string;
  participants: number;
  accessibility_features: string[];
  activity_id: string;
  created_by: string;
}

const ACTIVITY_OPTIONS = [
  { 
    id: 'running',
    name: "Running",
    icon: 'fitness' as const,
    color: '#FF6B6B',
    gradient: ['#FF6B6B', '#EE5253'] as [string, string]
  },
  { 
    id: 'walking',
    name: "Walking",
    icon: 'walk' as const,
    color: '#2E7D32',
    gradient: ['#2E7D32', '#1B5E20'] as [string, string]
  },
  { 
    id: 'biking', // must match the category saved in the database
    name: "Cycling",
    icon: 'bicycle' as const,
    color: '#2196F3',
    gradient: ['#2196F3', '#1976D2'] as [string, string]
  }
];

const EventCard = ({ event, onPress }: { event: Event, onPress: () => void }) => {
  const eventDate = new Date(event.date);
  const month = eventDate.toLocaleDateString('en-US', { month: 'short' });
  const day = eventDate.getDate();

  return (
    <Pressable
      style={styles.eventCard}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={describeEvent(event)}
    >
      <View style={styles.dateContainer}>
        <Text style={styles.monthText}>{month}</Text>
        <Text style={styles.dayText}>{day}</Text>
      </View>
      <View style={styles.eventInfo}>
        <Text style={styles.eventCardTitle}>{event.title}</Text>
        <View style={styles.eventCardDetail}>
          <Ionicons name="location-outline" size={16} color="#666" />
          <Text style={styles.eventCardDetailText}>{event.location}</Text>
        </View>
        <View style={styles.accessibilityTags}>
          {event.accessibility_features.map((feature, index) => (
            <View key={index} style={styles.featureTag}>
              <Text style={styles.featureTagText}>{feature}</Text>
            </View>
          ))}
        </View>
      </View>
      <Ionicons name="chevron-forward" size={24} color="#ccc" />
    </Pressable>
  );
};

const WeeklyProgressCard = () => {
  const [stats, setStats] = useState<Awaited<ReturnType<typeof getActivityStats>> | null>(null);

  // Reload whenever the tab is shown, so new logs are counted
  useFocusEffect(useCallback(() => {
    const fetchStats = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        setStats(await getActivityStats(user.id, { since: startOfWeek(new Date()) }));
      } catch (error) {
        console.error('Error fetching weekly progress:', error);
      }
    };
    fetchStats();
  }, []));

  return (
    <LinearGradient
      colors={['#5E4BD8', '#6F4FC4']} // Purple gradient colors
      style={styles.cardContainer}
    >
      <View style={styles.headerSection}>
        <View>
          <Text style={styles.headerTitle} accessibilityRole="header">This Week</Text>
          {stats?.sessions === 0 && (
            <Text style={styles.progressText}>No activities logged yet</Text>
          )}
        </View>
      </View>

      <View style={styles.statsSection}>
        <View
          style={styles.statItem}
          accessible
          accessibilityLabel={stats ? `Activities: ${stats.sessions}` : 'Activities: loading'}
        >
          <Text style={styles.statValue}>{stats?.sessions ?? '–'}</Text>
          <Text style={styles.statLabel}>Activities</Text>
        </View>
        <View
          style={styles.statItem}
          accessible
          accessibilityLabel={stats ? `Active minutes: ${stats.totalDuration}` : 'Active minutes: loading'}
        >
          <Text style={styles.statValue}>{stats?.totalDuration ?? '–'}</Text>
          <Text style={styles.statLabel}>Active Minutes</Text>
        </View>
        <View
          style={styles.statItem}
          accessible
          accessibilityLabel={stats ? `Distance: ${describeCount(stats.totalDistance, 'mile')}` : 'Distance: loading'}
        >
          <Text style={styles.statValue}>{stats ? `${stats.totalDistance} mi` : '–'}</Text>
          <Text style={styles.statLabel}>Distance</Text>
        </View>
      </View>
    </LinearGradient>
  );
};

const QuickStartCard = ({ activity, onPress }: { activity: typeof ACTIVITY_OPTIONS[0]; onPress: () => void }) => {
  return (
    <TouchableOpacity 
      style={styles.quickStartCard}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={activity.name}
      accessibilityHint="Shows activities of this type"
    >
      <View style={[styles.iconCircle, { backgroundColor: activity.color }]}>
        <Ionicons name={activity.icon} size={24} color="#fff" />
      </View>
      <Text style={styles.activityLabel}>{activity.name}</Text>
    </TouchableOpacity>
  );
};

const HomeScreen = () => {
  const [selectedActivity, setSelectedActivity] = useState<string | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const router = useRouter();

  useFocusEffect(useCallback(() => {
    fetchEvents();
  }, []));

  useFocusEffect(useCallback(() => {
    const fetchUnreadCount = async () => {
      try {
        const conversations = await getInbox();
        setUnreadCount(conversations.reduce((total, conversation) => total + conversation.unread_count, 0));
      } catch (error) {
        console.error('Error fetching unread messages:', error);
      }
    };
    fetchUnreadCount();
    return subscribeToMessages(null, fetchUnreadCount, fetchUnreadCount);
  }, []));

  const fetchEvents = async () => {
    try {
      const { data, error } = await supabase
        .from('community_events')
        .select('*')
        .not('is_public', 'is', false)
        .gte('date', new Date().toISOString())
        .order('date', { ascending: true })
        .limit(3);

      if (error) throw error;

      setEvents((data || []).map(event => ({
        ...event,
        accessibility_features: event.accessibility_features || []
      })));
    } catch (error) {
      console.error('Error fetching events:', error);
    }
  };

  const handleActivitySelect = (activity: typeof ACTIVITY_OPTIONS[0]) => {
    router.push({
      pathname: '/activitiesByType',
      params: { 
        type: activity.id,
        name: activity.name
      }
    });
  };

  const handleEventPress = (eventId: string) => {
    router.push(`/eventDetail?id=${eventId}`);
  };

  return (
    <View style={styles.container}>
      <Tabs.Screen options={{ headerRight: () => <InboxButton unreadCount={unreadCount} /> }} />
      <ScrollView style={styles.scrollView}>
        <WeeklyProgressCard />

        {/* Feed Section */}
        <View style={styles.feedSection}>
          <View style={styles.feedHeader}>
            <Text style={styles.sectionTitle} accessibilityRole="header">Feed</Text>
            <TouchableOpacity 
              onPress={() => router.push('/feed')}
              style={styles.viewAllButton}
              accessibilityRole="button"
              accessibilityLabel="View all posts"
            >
              <Text style={styles.viewAllText}>View All</Text>
              <Ionicons name="chevron-forward" size={16} color="#2E5BDB" />
            </TouchableOpacity>
          </View>
          
          <TouchableOpacity 
            style={styles.createPostButton}
            onPress={() => router.push('/createPost')}
            accessibilityRole="button"
            accessibilityLabel="Create a post"
          >
            <View style={styles.createPostContent}>
              <View style={styles.createPostAvatar}>
                <Ionicons name="person" size={20} color="#fff" />
              </View>
              <Text style={styles.createPostText}>Share what you're up to...</Text>
            </View>
            <Ionicons name="add-circle" size={24} color="#2E5BDB" />
          </TouchableOpacity>
        </View>

        <View style={styles.quickStartSection}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Quick Start</Text>
          <View style={styles.quickStartGrid}>
            {ACTIVITY_OPTIONS.map((activity) => (
              <QuickStartCard
                key={activity.id}
                activity={activity}
                onPress={() => handleActivitySelect(activity)}
              />
            ))}
          </View>
        </View>

        {/* Upcoming Events Section */}
        {events.length > 0 && (
          <View style={styles.eventsSection}>
            <Text style={styles.sectionTitle} accessibilityRole="header">Upcoming Events</Text>
            {events.map((event) => (
              <EventCard 
                key={event.id} 
                event={event} 
                onPress={() => handleEventPress(event.id)} 
              />
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  scrollView: {
    flex: 1,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#000',
    marginVertical: 20,
    marginLeft: 16,
  },
  cardContainer: {
    margin: 16,
    padding: 20,
    borderRadius: 20,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.25,
    shadowRadius: 5,
    elevation: 5,
  },
  headerSection: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: 'white',
  },
  progressText: {
    fontSize: 24,
    fontWeight: 'bold',
    color: 'white',
    marginTop: 8,
  },
  statsSection: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  statItem: {
    alignItems: 'center',
  },
  statValue: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
  },
  statLabel: {
    color: '#fff',
    fontSize: 12,
    marginTop: 4,
  },
  quickStartSection: {
    marginTop: 20,
    paddingHorizontal: 16,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#000',
    marginLeft: 16,
    marginBottom: 15,
  },
  quickStartGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  quickStartCard: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E0E0E0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  activityLabel: {
    color: '#333',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  eventsSection: {
    marginTop: 20,
    paddingHorizontal: 16,
  },
  eventCard: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#E0E0E0',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  dateContainer: {
    backgroundColor: '#F5F5F5',
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
    minWidth: 50,
    minHeight: 60,
    padding: 4,
  },
  monthText: {
    fontSize: 14,
    color: '#666',
    fontWeight: '500',
  },
  dayText: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#333',
  },
  eventInfo: {
    flex: 1,
  },
  eventCardTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1A1A1A',
    marginBottom: 4,
  },
  eventCardDetail: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  eventCardDetailText: {
    fontSize: 14,
    color: '#666',
    marginLeft: 4,
  },
  accessibilityTags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  featureTag: {
    backgroundColor: '#F0F0F0',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    marginRight: 8,
    marginBottom: 8,
  },
  featureTagText: {
    fontSize: 14,
    color: '#666',
  },
  feedSection: {
    marginTop: 20,
    paddingHorizontal: 16,
  },
  feedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
  },
  viewAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
  },
  viewAllText: {
    fontSize: 14,
    color: '#2E5BDB',
    fontWeight: '600',
    marginRight: 8,
  },
  createPostButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E0E0E0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  createPostContent: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  createPostAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#2E5BDB',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  createPostText: {
    color: '#333',
    fontSize: 14,
    fontWeight: '600',
  },
});

export default HomeScreen;