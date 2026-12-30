import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@/components/Icons';
import { announce } from '@/lib/accessibility';
import {
  MAX_MESSAGE_LENGTH,
  MESSAGE_PAGE_SIZE,
  Message,
  blockUser,
  formatMessageTime,
  getMessages,
  markConversationRead,
  mergeMessages,
  openConversation,
  reportConversation,
  sendMessage,
  subscribeToMessages,
} from '@/lib/messages';

const markRead = (conversationId: string) =>
  markConversationRead(conversationId)
    .catch(error => console.error('Error marking messages as read:', error));

export default function ChatScreen() {
  const { userId, name } = useLocalSearchParams<{ userId: string; name: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<Message>>(null);
  // Follow new messages only while the newest is on screen, so reading back isn't interrupted
  const atEnd = useRef(true);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(useCallback(() => {
    let active = true;
    let openId: string | null = null;
    let unsubscribe = () => {};

    const loadLatest = async (id: string) => {
      const latest = await getMessages(id);
      if (!active) return;
      const fullPage = latest.length === MESSAGE_PAGE_SIZE;

      setMessages(current => {
        // If too much was missed to join up with what's shown, start again from the newest
        const joinsUp = current.some(message => message.id === latest[0]?.id);
        return fullPage && !joinsUp ? latest : mergeMessages(current, latest);
      });
      setHasEarlier(current => current || fullPage);
      markRead(id);
    };

    const refresh = () => {
      if (openId) loadLatest(openId).catch(error => console.error('Error refreshing messages:', error));
    };

    const start = async () => {
      try {
        const id = await openConversation(userId);
        if (!active) return;
        openId = id;
        setConversationId(id);
        await loadLatest(id);
        if (!active) return;
        setLoadFailed(false);

        unsubscribe = subscribeToMessages(id, message => {
          if (!active) return;
          setMessages(current => mergeMessages(current, [message]));
          if (message.sender_id === userId) {
            announce(`${name}: ${message.content}`);
            if (AppState.currentState === 'active') markRead(id);
          }
        }, refresh);
      } catch (error) {
        console.error('Error opening chat:', error);
        if (active) setLoadFailed(true);
      } finally {
        if (active) setLoading(false);
      }
    };
    start();

    // Phones pause live updates in the background, so catch up on return
    const appState = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });

    return () => {
      active = false;
      unsubscribe();
      appState.remove();
    };
  }, [userId, name, attempt]));

  const loadEarlier = async () => {
    if (!conversationId || messages.length === 0) return;
    setLoadingEarlier(true);
    try {
      const earlier = await getMessages(conversationId, messages[0].created_at);
      atEnd.current = false;
      setMessages(current => mergeMessages(current, earlier));
      setHasEarlier(earlier.length === MESSAGE_PAGE_SIZE);
      announce(earlier.length > 0 ? 'Earlier messages loaded' : 'No earlier messages');
    } catch (error) {
      console.error('Error loading earlier messages:', error);
      Alert.alert('Error', 'Failed to load earlier messages');
    } finally {
      setLoadingEarlier(false);
    }
  };

  const handleSend = async () => {
    const content = draft.trim();
    if (!content || !conversationId) return;
    setSending(true);
    try {
      const message = await sendMessage(conversationId, content);
      atEnd.current = true;
      setMessages(current => mergeMessages(current, [message]));
      setDraft('');
      announce('Message sent');
    } catch (error: any) {
      console.error('Error sending message:', error);
      // 42501: the database's rules refused it
      Alert.alert('Message not sent', error?.code === '42501'
        ? `You can only message friends, and you and ${name} aren't friends right now.`
        : 'Please check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  const block = async () => {
    try {
      await blockUser(userId);
      announce(`${name} is blocked`);
      router.back();
    } catch (error) {
      console.error('Error blocking user:', error);
      Alert.alert('Error', `Failed to block ${name}. Please try again.`);
    }
  };

  const confirmBlock = () => {
    Alert.alert(
      `Block ${name}?`,
      "You won't be friends anymore, and they can't message you or send you friend requests. They won't be told. You can unblock them from their profile.",
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Block', style: 'destructive', onPress: block },
      ]
    );
  };

  const report = async () => {
    if (!conversationId) return;
    try {
      await reportConversation(conversationId);
      Alert.alert('Report sent', `Thank you. Do you also want to block ${name}?`, [
        { text: 'Not Now', style: 'cancel' },
        { text: 'Block', style: 'destructive', onPress: block },
      ]);
    } catch (error) {
      console.error('Error reporting conversation:', error);
      Alert.alert('Error', 'Failed to send your report. Please try again.');
    }
  };

  const confirmReport = () => {
    Alert.alert(
      `Report ${name}?`,
      "We'll receive a copy of the most recent messages in this chat. They won't be told.",
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Report', style: 'destructive', onPress: report },
      ]
    );
  };

  const showOptions = () => {
    Alert.alert(name, undefined, [
      { text: 'Report', onPress: confirmReport },
      { text: 'Block', style: 'destructive', onPress: confirmBlock },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const retry = () => {
    setLoading(true);
    setLoadFailed(false);
    setAttempt(current => current + 1);
  };

  const renderMessage = ({ item }: { item: Message }) => {
    const isMine = item.sender_id !== userId;
    const time = formatMessageTime(item.created_at);
    return (
      <View
        style={[styles.bubble, isMine ? styles.myBubble : styles.theirBubble]}
        accessible
        accessibilityLabel={`${isMine ? 'You' : name}, ${time}. ${item.content}`}
      >
        <Text style={[styles.bubbleText, isMine && styles.myText]}>{item.content}</Text>
        <Text style={[styles.bubbleTime, isMine && styles.myText]}>{time}</Text>
      </View>
    );
  };

  const followNewest = () => {
    if (atEnd.current) listRef.current?.scrollToEnd({ animated: false });
  };

  const canSend = draft.trim().length > 0 && !sending;

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
    >
      <Stack.Screen
        options={{
          title: name,
          headerShadowVisible: false,
          headerRight: () => conversationId && (
            <TouchableOpacity
              style={styles.optionsButton}
              onPress={showOptions}
              accessibilityRole="button"
              accessibilityLabel={`Report or block ${name}`}
            >
              <Ionicons name="ellipsis-horizontal" size={24} color="#333" />
            </TouchableOpacity>
          ),
        }}
      />

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#2E5BDB" />
          <Text style={styles.notice} accessibilityLiveRegion="polite">Loading chat...</Text>
        </View>
      ) : loadFailed ? (
        <View style={styles.centered}>
          <Text style={styles.notice} accessibilityLiveRegion="polite">Couldn't open this chat</Text>
          <TouchableOpacity style={styles.textButton} onPress={retry} accessibilityRole="button">
            <Text style={styles.textButtonLabel}>Try Again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <FlatList
            ref={listRef}
            style={styles.list}
            data={messages}
            renderItem={renderMessage}
            keyExtractor={item => item.id}
            contentContainerStyle={styles.listContent}
            // Keeps the same messages in view when earlier ones are added above
            maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
            onContentSizeChange={followNewest}
            onLayout={followNewest}
            onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
              atEnd.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 80;
            }}
            scrollEventThrottle={100}
            ListHeaderComponent={hasEarlier ? (
              <TouchableOpacity
                style={styles.textButton}
                onPress={loadEarlier}
                disabled={loadingEarlier}
                accessibilityRole="button"
                accessibilityLabel="Load earlier messages"
                accessibilityState={{ busy: loadingEarlier }}
              >
                {loadingEarlier
                  ? <ActivityIndicator color="#2E5BDB" />
                  : <Text style={styles.textButtonLabel}>Load earlier messages</Text>}
              </TouchableOpacity>
            ) : null}
            ListEmptyComponent={<Text style={styles.notice}>No messages yet. Say hello!</Text>}
          />

          <View style={[styles.inputRow, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <TextInput
              style={styles.input}
              placeholder="Write a message"
              placeholderTextColor="#6B6B6B"
              value={draft}
              onChangeText={setDraft}
              maxLength={MAX_MESSAGE_LENGTH}
              multiline
              accessibilityLabel={`Message to ${name}`}
            />
            <TouchableOpacity
              style={[styles.sendButton, !canSend && styles.sendButtonDisabled]}
              onPress={handleSend}
              disabled={!canSend}
              accessibilityRole="button"
              accessibilityLabel="Send message"
              accessibilityState={{ busy: sending }}
            >
              {sending
                ? <ActivityIndicator size="small" color="#fff" />
                : <Ionicons name="send" size={20} color="#fff" />}
            </TouchableOpacity>
          </View>
        </>
      )}
    </KeyboardAvoidingView>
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
  notice: {
    marginVertical: 12,
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
  },
  optionsButton: {
    padding: 12,
  },
  list: {
    flex: 1,
  },
  listContent: {
    padding: 16,
    gap: 8,
  },
  bubble: {
    maxWidth: '85%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
  },
  myBubble: {
    alignSelf: 'flex-end',
    backgroundColor: '#2E5BDB',
  },
  theirBubble: {
    alignSelf: 'flex-start',
    backgroundColor: '#F0F0F0',
  },
  bubbleText: {
    fontSize: 16,
    lineHeight: 22,
    color: '#1A1A1A',
  },
  bubbleTime: {
    marginTop: 4,
    fontSize: 12,
    color: '#595959',
  },
  myText: {
    color: '#fff',
  },
  textButton: {
    minHeight: 48,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  textButtonLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2E5BDB',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#f0f0f0',
  },
  input: {
    flex: 1,
    minHeight: 48,
    maxHeight: 160,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 24,
    backgroundColor: '#f5f5f5',
    fontSize: 16,
    color: '#1A1A1A',
  },
  sendButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#2E5BDB',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendButtonDisabled: {
    backgroundColor: '#B0B0B0',
  },
});
