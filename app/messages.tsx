import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@/components/Icons';
import { describe } from '@/lib/accessibility';
import { InboxItem, formatMessageTime, getInbox, subscribeToMessages } from '@/lib/messages';

export default function MessagesScreen() {
  const router = useRouter();
  const [conversations, setConversations] = useState<InboxItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const loadInbox = useCallback(async () => {
    try {
      setConversations(await getInbox());
      setLoadFailed(false);
    } catch (error) {
      console.error('Error fetching messages:', error);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    loadInbox();
    return subscribeToMessages(null, loadInbox, loadInbox);
  }, [loadInbox]));

  const renderConversation = ({ item }: { item: InboxItem }) => {
    const preview = item.last_message_is_mine ? `You: ${item.last_message}` : item.last_message;
    const time = formatMessageTime(item.last_message_at);
    const unread = item.unread_count > 0;

    return (
      <TouchableOpacity
        style={styles.conversation}
        onPress={() => router.push({
          pathname: '/chat',
          params: { userId: item.other_user_id, name: item.name },
        })}
        accessibilityRole="button"
        accessibilityLabel={describe(item.name, unread && `${item.unread_count} unread`, preview, time)}
      >
        {item.avatar_url ? (
          <Image source={{ uri: item.avatar_url }} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, styles.avatarPlaceholder]}>
            <Text style={styles.avatarText}>{item.name[0]}</Text>
          </View>
        )}
        <View style={styles.conversationText}>
          <Text style={styles.name}>{item.name}</Text>
          <Text style={[styles.preview, unread && styles.previewUnread]} numberOfLines={2}>{preview}</Text>
          <Text style={styles.time}>{time}</Text>
        </View>
        {unread && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{item.unread_count}</Text>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: 'Messages', headerShadowVisible: false }} />

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#2E5BDB" />
          <Text style={styles.message} accessibilityLiveRegion="polite">Loading messages...</Text>
        </View>
      ) : loadFailed && conversations.length === 0 ? (
        <View style={styles.centered}>
          <Text style={styles.message} accessibilityLiveRegion="polite">Couldn't load your messages</Text>
          <TouchableOpacity style={styles.button} onPress={loadInbox} accessibilityRole="button">
            <Text style={styles.buttonText}>Try Again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={conversations}
          renderItem={renderConversation}
          keyExtractor={item => item.conversation_id}
          contentContainerStyle={conversations.length === 0 ? styles.emptyContent : styles.listContent}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          ListEmptyComponent={
            <View style={styles.centered}>
              <Ionicons name="chatbubbles-outline" size={64} color="#ccc" />
              <Text style={styles.emptyTitle}>No Messages Yet</Text>
              <Text style={styles.message}>Choose a friend, then tap Message on their profile.</Text>
              <TouchableOpacity
                style={styles.button}
                onPress={() => router.push('/friendsList')}
                accessibilityRole="button"
              >
                <Text style={styles.buttonText}>Choose a Friend</Text>
              </TouchableOpacity>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  message: {
    marginTop: 12,
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
  },
  emptyTitle: {
    marginTop: 16,
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
  },
  emptyContent: {
    flexGrow: 1,
  },
  listContent: {
    padding: 16,
  },
  conversation: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },
  conversationText: {
    flex: 1,
    marginHorizontal: 12,
  },
  avatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
  },
  avatarPlaceholder: {
    backgroundColor: '#2E5BDB',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '600',
  },
  name: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  preview: {
    marginTop: 2,
    fontSize: 14,
    color: '#666',
  },
  previewUnread: {
    color: '#1A1A1A',
    fontWeight: '600',
  },
  time: {
    marginTop: 2,
    fontSize: 12,
    color: '#666',
  },
  badge: {
    minWidth: 24,
    minHeight: 24,
    paddingHorizontal: 6,
    borderRadius: 12,
    backgroundColor: '#D70015',
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
  button: {
    marginTop: 20,
    minHeight: 48,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 24,
    backgroundColor: '#2E5BDB',
    justifyContent: 'center',
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  separator: {
    height: 1,
    backgroundColor: '#E0E0E0',
  },
});
