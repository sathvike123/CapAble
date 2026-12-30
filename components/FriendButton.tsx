import React, { useCallback, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  Friendship,
  acceptFriendRequest,
  cancelFriendRequest,
  getFriendship,
  sendFriendRequest,
} from '@/lib/friends';
import { announce } from '@/lib/accessibility';
import { unblockUser } from '@/lib/messages';

const FriendButton = ({ userId, name, onChange }: {
  userId: string;
  name: string;
  onChange?: () => void;
}) => {
  const router = useRouter();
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

  const run = async (action: () => Promise<void>, successMessage: string, failureMessage: string) => {
    setBusy(true);
    try {
      await action();
      announce(successMessage);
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
      <View style={styles.row}>
        <View
          style={[styles.button, styles.friends]}
          accessible
          accessibilityLabel={`You and ${name} are friends`}
        >
          <Text style={styles.text}>Friends</Text>
        </View>
        <TouchableOpacity
          style={styles.button}
          onPress={() => router.push({ pathname: '/chat', params: { userId, name } })}
          accessibilityRole="button"
          accessibilityLabel={`Message ${name}`}
        >
          <Text style={styles.text}>Message</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (friendship.status === 'blocked') {
    return (
      <TouchableOpacity
        style={[styles.button, styles.cancel]}
        onPress={() => run(() => unblockUser(userId), `${name} is unblocked`, `Failed to unblock ${name}`)}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={`Unblock ${name}`}
        accessibilityState={{ busy }}
      >
        <Text style={[styles.text, styles.cancelText]}>Unblock</Text>
      </TouchableOpacity>
    );
  }

  if (friendship.status === 'sent') {
    return (
      <View style={styles.row}>
        <View
          style={[styles.button, styles.pending]}
          accessible
          accessibilityLabel={`Friend request to ${name} is pending`}
        >
          <Text style={[styles.text, styles.pendingText]}>• Pending</Text>
        </View>
        <TouchableOpacity
          style={[styles.button, styles.cancel]}
          onPress={() => run(() => cancelFriendRequest(friendship.requestId), 'Friend request cancelled', 'Failed to cancel friend request')}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={`Cancel friend request to ${name}`}
          accessibilityState={{ busy }}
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
        ? run(() => acceptFriendRequest(friendship.requestId), 'Friend request accepted', 'Failed to accept friend request')
        : run(() => sendFriendRequest(userId), 'Friend request sent', 'Failed to send friend request')}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={received ? `Accept friend request from ${name}` : `Add ${name} as a friend`}
      accessibilityState={{ busy }}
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
    backgroundColor: '#0062CC',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 24,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
  },
  friends: {
    backgroundColor: '#1E7B34',
  },
  pending: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#9A5700',
  },
  cancel: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#D70015',
  },
  text: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  pendingText: {
    color: '#9A5700',
  },
  cancelText: {
    color: '#D70015',
  },
});

export default FriendButton;
