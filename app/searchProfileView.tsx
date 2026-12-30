import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Image } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { supabase } from '@/lib/supabase';
import FriendButton from '@/components/FriendButton';
import { describeCount } from '@/lib/accessibility';

interface Profile {
  id: string;
  name: string;
  avatar_url: string | null;
}

interface Details {
  age: number | null;
  gender: string | null;
}

export default function SearchProfileView() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [details, setDetails] = useState<Details | null>(null);
  const [loading, setLoading] = useState(true);
  const [friendStats, setFriendStats] = useState({
    activities: 0,
    following: 0,
    followers: 0
  });

  useEffect(() => {
    fetchProfile();
    fetchDetails();
    fetchFriendStats();
  }, [userId]);

  const fetchProfile = async () => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, name, avatar_url')
        .eq('id', userId)
        .single();

      if (error) throw error;
      setProfile(data);
    } catch (error) {
      console.error('Error fetching profile:', error);
    } finally {
      setLoading(false);
    }
  };

  // The database only returns these to the person themselves and their friends
  const fetchDetails = async () => {
    const { data, error } = await supabase
      .from('profile_details')
      .select('age, gender')
      .eq('id', userId)
      .maybeSingle();
    if (error) console.error('Error fetching profile details:', error);
    setDetails(data);
  };

  const fetchFriendStats = async () => {
    try {
      // Get friend count
      const { count: followingCount } = await supabase
        .from('friendships')
        .select('*', { count: 'exact' })
        .eq('user1_id', userId);

      const { count: followersCount } = await supabase
        .from('friendships')
        .select('*', { count: 'exact' })
        .eq('user2_id', userId);

      // Get activities count (you'll need to implement this based on your activities table)
      const activitiesCount = 0;

      setFriendStats({
        activities: activitiesCount,
        following: followingCount || 0,
        followers: followersCount || 0
      });
    } catch (error) {
      console.error('Error fetching friend stats:', error);
    }
  };

  if (loading) {
    return (
      <View style={styles.container}>
        <Text>Loading...</Text>
      </View>
    );
  }

  if (!profile) {
    return (
      <View style={styles.container}>
        <Text>Profile not found</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container}>
      <View style={styles.profileHeader}>
        <View style={styles.avatarContainer}>
          {profile.avatar_url ? (
            <Image source={{ uri: profile.avatar_url }} style={styles.avatar} />
          ) : (
            <View style={styles.avatar} />
          )}
        </View>
        <Text style={styles.name} accessibilityRole="header">{profile.name}</Text>
        <View style={styles.statsContainer}>
          <View style={styles.statItem} accessible accessibilityLabel={describeCount(friendStats.activities, 'activity', 'activities')}>
            <Text style={styles.statNumber}>{friendStats.activities}</Text>
            <Text style={styles.statLabel}>Activities</Text>
          </View>
          <View style={styles.statItem} accessible accessibilityLabel={`Following ${friendStats.following}`}>
            <Text style={styles.statNumber}>{friendStats.following}</Text>
            <Text style={styles.statLabel}>Following</Text>
          </View>
          <View style={styles.statItem} accessible accessibilityLabel={describeCount(friendStats.followers, 'follower')}>
            <Text style={styles.statNumber}>{friendStats.followers}</Text>
            <Text style={styles.statLabel}>Followers</Text>
          </View>
        </View>
        <View style={styles.actionButtons}>
          <FriendButton userId={profile.id} name={profile.name} onChange={fetchDetails} />
        </View>
      </View>

      {details && (
        <View style={styles.infoSection}>
          {details.age !== null && (
            <View style={styles.infoItem} accessible accessibilityLabel={`Age: ${details.age}`}>
              <Text style={styles.infoLabel}>Age</Text>
              <Text style={styles.infoValue}>{details.age}</Text>
            </View>
          )}
          {details.gender && (
            <View style={styles.infoItem} accessible accessibilityLabel={`Gender: ${details.gender}`}>
              <Text style={styles.infoLabel}>Gender</Text>
              <Text style={styles.infoValue}>{details.gender}</Text>
            </View>
          )}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  profileHeader: {
    alignItems: 'center',
    paddingVertical: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  avatarContainer: {
    marginBottom: 16,
  },
  avatar: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: '#f0f0f0',
  },
  name: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 16,
  },
  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    width: '100%',
    paddingHorizontal: 20,
    marginBottom: 20,
  },
  statItem: {
    alignItems: 'center',
  },
  statNumber: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  statLabel: {
    fontSize: 14,
    color: '#666',
  },
  infoSection: {
    padding: 20,
  },
  infoItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  infoLabel: {
    fontSize: 16,
    color: '#666',
  },
  infoValue: {
    fontSize: 16,
    fontWeight: '500',
  },
  actionButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
  },
}); 