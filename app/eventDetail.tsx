import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, StatusBar, ActivityIndicator, Alert } from 'react-native';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { Ionicons } from '@/components/Icons';
import { supabase } from '@/lib/supabase';
import { LinearGradient } from 'expo-linear-gradient';
import { announce, describeCount } from '@/lib/accessibility';

interface Event {
  id: string;
  title: string;
  location: string;
  date: string;
  description: string | null;
  accessibility_features: string[];
  created_by: string;
  max_participants: number | null;
}

const EventDetailScreen = () => {
  const { id: eventId } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [event, setEvent] = useState<Event | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [participantCount, setParticipantCount] = useState(0);
  const [isParticipating, setIsParticipating] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [creatorName, setCreatorName] = useState('');

  useEffect(() => {
    fetchEventDetails();
  }, [eventId]);

  const fetchEventDetails = async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const { data, error } = await supabase
        .from('community_events')
        .select('*')
        .eq('id', eventId)
        .maybeSingle();

      if (error) throw error;
      if (!data) {
        setEvent(null);
        return;
      }

      // The event can still be shown if either of these fails
      const [{ data: creator, error: creatorError }] = await Promise.all([
        supabase.from('profiles').select('name').eq('id', data.created_by).maybeSingle(),
        fetchParticipation(),
      ]);
      if (creatorError) console.error('Error fetching event organizer:', creatorError);

      setCreatorName(creator?.name || 'Unknown');
      setEvent({
        ...data,
        accessibility_features: (data.accessibility_features || []).filter(Boolean),
      });
    } catch (error) {
      console.error('Error fetching event details:', error);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const fetchParticipation = async () => {
    const { data: { user } } = await supabase.auth.getUser();

    const { data, count, error } = await supabase
      .from('event_participants')
      .select('user_id', { count: 'exact' })
      .eq('event_id', eventId);

    if (error) {
      console.error('Error fetching participants:', error);
      return;
    }
    setParticipantCount(count || 0);
    setIsParticipating(data.some(participant => participant.user_id === user?.id));
  };

  const updateParticipation = async (join: boolean) => {
    setUpdating(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        Alert.alert('Error', 'Please sign in to join events');
        return;
      }

      const { error } = join
        ? await supabase
            .from('event_participants')
            .insert({ event_id: eventId, user_id: user.id })
        : await supabase
            .from('event_participants')
            .delete()
            .match({ event_id: eventId, user_id: user.id });

      if (error?.message === 'event_full') {
        Alert.alert('Event Full', 'There are no places left for this event.');
      } else if (error && error.code !== '23505') { // 23505: already joined
        throw error;
      } else {
        announce(join ? 'You joined this event' : 'You left this event');
      }

      await fetchParticipation();
    } catch (error) {
      console.error('Error updating participation:', error);
      Alert.alert('Error', join ? 'Failed to join event' : 'Failed to leave event');
    } finally {
      setUpdating(false);
    }
  };

  const handleJoinEvent = () => {
    if (!isParticipating) {
      updateParticipation(true);
      return;
    }
    Alert.alert(
      'Leave Event',
      'Are you sure you want to leave this event?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: () => updateParticipation(false) },
      ]
    );
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <Stack.Screen options={{ title: 'Event' }} />
        <StatusBar barStyle="dark-content" />
        <ActivityIndicator size="large" color="#2E5BDB" />
        <Text style={styles.loadingText} accessibilityLiveRegion="polite">Loading event details...</Text>
      </View>
    );
  }

  if (!event) {
    return (
      <View style={styles.loadingContainer}>
        <Stack.Screen options={{ title: 'Event' }} />
        <StatusBar barStyle="dark-content" />
        <Ionicons name="alert-circle-outline" size={48} color="#666" />
        <Text style={styles.loadingText} accessibilityLiveRegion="polite">
          {loadFailed ? "Couldn't load this event" : 'Event not found'}
        </Text>
        <TouchableOpacity
          style={[styles.joinButton, { marginTop: 20 }]}
          onPress={loadFailed ? fetchEventDetails : () => router.back()}
          accessibilityRole="button"
        >
          <Text style={styles.joinButtonText}>{loadFailed ? 'Try Again' : 'Go Back'}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const isFull = event.max_participants !== null && participantCount >= event.max_participants;
  const eventDate = new Date(event.date);
  const formattedDate = eventDate.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const formattedTime = eventDate.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <Stack.Screen 
        options={{
          title: event.title,
          headerTransparent: true,
          headerTintColor: 'white',
          headerShadowVisible: false,
          headerBackground: () => (
            <LinearGradient
              colors={['rgba(0,0,0,0.4)', 'rgba(0,0,0,0)']}
              style={{ flex: 1 }}
            />
          ),
        }} 
      />
      
      <ScrollView style={styles.scrollView} showsVerticalScrollIndicator={false}>
        {/* Header Section */}
        <View style={styles.headerContainer}>
          <LinearGradient
            colors={['#2E5BDB', '#2347B0']}
            style={styles.headerGradient}
          >
            <View style={styles.headerContent}>
              <View style={styles.dateContainer}>
                <Text style={styles.dateText}>{formattedDate}</Text>
                <Text style={styles.timeText}>{formattedTime}</Text>
              </View>
              <View style={styles.locationContainer}>
                <Ionicons name="location" size={24} color="white" />
                <Text style={styles.locationText}>{event.location}</Text>
              </View>
              <View style={styles.participantsContainer}>
                <Ionicons name="people" size={24} color="white" />
                <Text
                  style={styles.participantsText}
                  accessibilityLabel={event.max_participants === null
                    ? `${describeCount(participantCount, 'participant')}, no limit`
                    : `${participantCount} of ${describeCount(event.max_participants, 'participant')}`}
                >
                  {participantCount} / {event.max_participants ?? 'Unlimited'} participants
                </Text>
              </View>
            </View>
          </LinearGradient>
        </View>

        {/* Main Content */}
        <View style={styles.mainContent}>
          {/* Accessibility Features */}
          <View style={styles.sectionContainer}>
            <Text style={styles.sectionTitle} accessibilityRole="header">Accessibility Features</Text>
            <View style={styles.featuresContainer}>
              {event.accessibility_features.length === 0 && (
                <Text style={styles.descriptionText}>None listed</Text>
              )}
              {event.accessibility_features.map((feature, index) => (
                <View key={index} style={styles.featureTag}>
                  <Ionicons name="checkmark-circle" size={20} color="#2E7D32" style={styles.featureIcon} />
                  <Text style={styles.featureTagText}>{feature}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* Description */}
          {event.description && (
            <View style={styles.sectionContainer}>
              <Text style={styles.sectionTitle} accessibilityRole="header">About this Event</Text>
              <Text style={styles.descriptionText}>{event.description}</Text>
            </View>
          )}

          {/* Map Section */}
          <View style={styles.sectionContainer}>
            <Text style={styles.sectionTitle} accessibilityRole="header">Location</Text>
            <View style={styles.mapContainer}>
              <Ionicons name="map" size={48} color="#2E5BDB" />
              <Text style={styles.mapPlaceholderText}>Map view coming soon</Text>
            </View>
          </View>

          {/* Organizer */}
          <View style={styles.sectionContainer}>
            <Text style={styles.sectionTitle} accessibilityRole="header">Organizer</Text>
            <View style={styles.organizerContainer} accessible accessibilityLabel={`${creatorName}, event host`}>
              <View style={styles.organizerAvatar}>
                <Text style={styles.organizerInitials}>{creatorName.charAt(0)}</Text>
              </View>
              <View style={styles.organizerInfo}>
                <Text style={styles.organizerName}>{creatorName}</Text>
                <Text style={styles.organizerRole}>Event Host</Text>
              </View>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Join Button */}
      <View style={styles.bottomContainer}>
        <TouchableOpacity 
          style={[
            styles.joinButton,
            isParticipating ? styles.leaveButton : {}
          ]}
          onPress={handleJoinEvent}
          disabled={updating || (isFull && !isParticipating)}
          accessibilityRole="button"
          accessibilityLabel={isParticipating ? 'Leave event' : isFull ? 'Event full' : 'Join event'}
          accessibilityState={{ busy: updating }}
        >
          {updating ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.joinButtonText}>
              {isParticipating ? 'Leave Event' : isFull ? 'Event Full' : 'Join Event'}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  scrollView: {
    flex: 1,
  },
  headerContainer: {
    minHeight: 280,
  },
  headerGradient: {
    justifyContent: 'center',
    padding: 20,
    flexGrow: 1,
  },
  headerContent: {
    marginTop: 60,
  },
  dateContainer: {
    marginBottom: 20,
  },
  dateText: {
    fontSize: 28,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 4,
  },
  timeText: {
    fontSize: 18,
    color: 'rgba(255,255,255,0.9)',
  },
  locationContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  locationText: {
    fontSize: 18,
    color: 'white',
    marginLeft: 8,
  },
  participantsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  participantsText: {
    fontSize: 18,
    color: 'white',
    marginLeft: 8,
  },
  mainContent: {
    flex: 1,
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    marginTop: -24,
    paddingTop: 16,
    paddingBottom: 100,
  },
  sectionContainer: {
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: '#333',
    marginBottom: 16,
  },
  featuresContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  featureTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E0E0E0',
  },
  featureIcon: {
    marginRight: 8,
  },
  featureTagText: {
    fontSize: 16,
    color: '#333',
  },
  descriptionText: {
    fontSize: 16,
    color: '#666',
    lineHeight: 24,
  },
  mapContainer: {
    backgroundColor: '#F8F9FA',
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 200,
  },
  mapPlaceholderText: {
    marginTop: 12,
    fontSize: 16,
    color: '#666',
  },
  organizerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  organizerAvatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#2E5BDB',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  organizerInitials: {
    color: 'white',
    fontSize: 20,
    fontWeight: 'bold',
  },
  organizerInfo: {
    flex: 1,
  },
  organizerName: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
    marginBottom: 4,
  },
  organizerRole: {
    fontSize: 14,
    color: '#666',
  },
  bottomContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'white',
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#F0F0F0',
  },
  joinButton: {
    backgroundColor: '#2E5BDB',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  leaveButton: {
    backgroundColor: '#D70015',
  },
  joinButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: '600',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#fff',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: '#666',
  },
});

export default EventDetailScreen; 