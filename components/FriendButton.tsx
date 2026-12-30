import React, { useCallback, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import {
  Friendship,
  acceptFriendRequest,
  cancelFriendRequest,
  getFriendship,
  sendFriendRequest,
} from '@/lib/friends';

const FriendButton = ({ userId, onChange }: { userId: string; onChange?: () => void }) => {
  const [friendship, setFriendship] = useState<Friendship | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setFriendship(await getFriendship(userId));
    } catch (error) {
      console.error('Error fetching friendship status:', error);
    }
  }, [userId]);

  useFocusEffect(useCallback(() => {
    refresh();
  }, [refresh]));

  const run = async (action: () => Promise<void>, failureMessage: string) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      console.error(failureMessage, error);
      Alert.alert('Error', failureMessage);
    }
    // Always show what the database says, including after a failure
    await refresh();
    onChange?.();
    setBusy(false);
  };

  if (!friendship || friendship.status === 'self') return null;

  if (friendship.status === 'friends') {
    return (
      <View style={[styles.button, styles.friends]}>
        <Text style={styles.text}>Friends</Text>
      </View>
    );
  }

  if (friendship.status === 'sent') {
    return (
      <View style={styles.row}>
        <View style={[styles.button, styles.pending]}>
          <Text style={[styles.text, styles.pendingText]}>• Pending</Text>
        </View>
        <TouchableOpacity
          style={[styles.button, styles.cancel]}
          onPress={() => run(() => cancelFriendRequest(friendship.requestId), 'Failed to cancel friend request')}
          disabled={busy}
        >
          <Text style={[styles.text, styles.cancelText]}>Cancel</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const received = friendship.status === 'received';
  return (
    <TouchableOpacity
      style={styles.button}
      onPress={() => friendship.status === 'received'
        ? run(() => acceptFriendRequest(friendship.requestId), 'Failed to accept friend request')
        : run(() => sendFriendRequest(userId), 'Failed to send friend request')}
      disabled={busy}
    >
      <Text style={styles.text}>{received ? 'Accept Request' : 'Add Friend'}</Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  button: {
    backgroundColor: '#007AFF',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
    alignItems: 'center',
  },
  friends: {
    backgroundColor: '#34C759',
  },
  pending: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#FF9500',
  },
  cancel: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#FF3B30',
  },
  text: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  pendingText: {
    color: '#FF9500',
  },
  cancelText: {
    color: '#FF3B30',
  },
});

export default FriendButton;
