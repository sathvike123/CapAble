import React, { useState, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Image, ActivityIndicator, RefreshControl, Alert } from 'react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@/components/Icons';
import { supabase } from '@/lib/supabase';
import { getActivityIcon } from '@/constants/activityIcons';
import { format } from 'date-fns';
import { describeCount } from '@/lib/accessibility';

interface Post {
  id: string;
  user_id: string;
  content: string;
  image_url: string | null;
  activity_id: string | null;
  created_at: string;
  user: {
    id: string;
    name: string;
    pfpUrl: string | null;
  };
  activity: {
    name: string;
    category: string;
  } | null;
  liked_by_me: boolean;
  likes_count: number;
  comments_count: number;
  participants: {
    id: string;
    name: string;
  }[];
}

const POSTS_PER_PAGE = 20;

export default function FeedScreen() {
  const router = useRouter();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const postCount = useRef(0);
  const fetching = useRef(false);
  const [hasOlder, setHasOlder] = useState(false);
  const likesInProgress = useRef(new Set<string>());

  // Reload on return, so new comments are counted
  useFocusEffect(useCallback(() => {
    fetchPosts();
  }, []));

  // Loads the newest posts, or the page after the oldest one shown
  const fetchPosts = async (before?: string) => {
    if (before && fetching.current) return;
    fetching.current = true;
    // When reloading, fetch as many as are already shown, so the list doesn't jump
    // (1,000 is the most the API returns at once).
    const limit = before ? POSTS_PER_PAGE : Math.min(Math.max(POSTS_PER_PAGE, postCount.current), 1000);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      let query = supabase
        .from('posts')
        .select(`
          *,
          user:user_id (
            id,
            name,
            pfpUrl:avatar_url
          ),
          activity:activity_id (
            name,
            category
          ),
          participants:post_participants (
            user:user_id (
              id,
              name
            )
          ),
          my_likes:post_likes (user_id)
        `)
        .eq('my_likes.user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (before) query = query.lt('created_at', before);

      const { data, error } = await query;

      if (error) throw error;

      // Transform the data to match our Post interface
      const transformedPosts: Post[] = (data || []).map((post: any) => ({
        id: post.id,
        user_id: post.user_id,
        content: post.content,
        image_url: post.image_url,
        activity_id: post.activity_id,
        created_at: post.created_at,
        user: post.user,
        activity: post.activity,
        liked_by_me: post.my_likes.length > 0,
        likes_count: post.likes_count || 0,
        comments_count: post.comments_count || 0,
        participants: post.participants?.map((p: any) => p.user) || []
      }));

      setHasOlder(transformedPosts.length === limit);
      setPosts(current => {
        const shown = before ? current : [];
        const known = new Set(shown.map(post => post.id));
        const next = [...shown, ...transformedPosts.filter(post => !known.has(post.id))];
        postCount.current = next.length;
        return next;
      });
    } catch (error) {
      console.error('Error fetching posts:', error);
    } finally {
      fetching.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchPosts();
  };

  const setLiked = (postId: string, liked: boolean) => {
    setPosts(prev => prev.map(post =>
      post.id === postId && post.liked_by_me !== liked
        ? { ...post, liked_by_me: liked, likes_count: Math.max(post.likes_count + (liked ? 1 : -1), 0) }
        : post
    ));
  };

  const handleLike = async (post: Post) => {
    // Ignore extra taps until the last one is saved
    if (likesInProgress.current.has(post.id)) return;
    likesInProgress.current.add(post.id);

    const liked = !post.liked_by_me;
    setLiked(post.id, liked); // show it straight away
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not signed in');

      // The database updates likes_count itself
      const { error } = liked
        ? await supabase.from('post_likes').insert({ post_id: post.id, user_id: user.id })
        : await supabase.from('post_likes').delete().match({ post_id: post.id, user_id: user.id });
      if (error && error.code !== '23505') throw error; // 23505: already liked
    } catch (error) {
      console.error('Error updating like:', error);
      setLiked(post.id, !liked);
      Alert.alert('Error', liked ? 'Failed to like post' : 'Failed to unlike post');
    } finally {
      likesInProgress.current.delete(post.id);
    }
  };

  const handleComment = (postId: string) => {
    // Navigate to comments screen
    router.push(`/comments?postId=${postId}`);
  };

  const renderPost = ({ item }: { item: Post }) => {
    const formattedDate = format(new Date(item.created_at), 'MMM d, yyyy');
    
    return (
      <View style={styles.postCard}>
        <View style={styles.postHeader}>
          <View
            style={styles.userInfo}
            accessible
            accessibilityLabel={`Post by ${item.user.name}, ${formattedDate}`}
          >
            {item.user.pfpUrl ? (
              <Image source={{ uri: item.user.pfpUrl }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatar, styles.avatarPlaceholder]}>
                <Text style={styles.avatarText}>{item.user.name[0]}</Text>
              </View>
            )}
            <View>
              <Text style={styles.userName}>{item.user.name}</Text>
              <Text style={styles.postDate}>{formattedDate}</Text>
            </View>
          </View>
        </View>

        {item.activity && (
          <View style={styles.activityTag} accessible accessibilityLabel={`Activity: ${item.activity.name}`}>
            <Ionicons 
              name={getActivityIcon(item.activity.category)} 
              size={16} 
              color="#2E5BDB" 
            />
            <Text style={styles.activityText}>{item.activity.name}</Text>
          </View>
        )}

        <Text style={styles.postContent}>{item.content}</Text>

        {item.image_url && (
          <Image
            source={{ uri: item.image_url }}
            style={styles.postImage}
            accessible
            accessibilityRole="image"
            accessibilityLabel={`Photo posted by ${item.user.name}`}
          />
        )}

        {item.participants.length > 0 && (
          <View
            style={styles.participantsContainer}
            accessible
            accessibilityLabel={`With ${item.participants.map(participant => participant.name).join(', ')}`}
          >
            <Text style={styles.participantsLabel}>With:</Text>
            <View style={styles.participantsList}>
              {item.participants.map((participant, index) => (
                <Text key={participant.id} style={styles.participantName}>
                  {participant.name}{index < item.participants.length - 1 ? ', ' : ''}
                </Text>
              ))}
            </View>
          </View>
        )}

        <View style={styles.postActions}>
          <TouchableOpacity 
            style={styles.actionButton} 
            onPress={() => handleLike(item)}
            accessibilityRole="button"
            accessibilityLabel={`Like, ${describeCount(item.likes_count, 'like')}`}
            accessibilityState={{ selected: item.liked_by_me }}
          >
            <Ionicons
              name={item.liked_by_me ? 'heart' : 'heart-outline'}
              size={24}
              color={item.liked_by_me ? '#D70015' : '#666'}
            />
            <Text style={styles.actionText}>{item.likes_count}</Text>
          </TouchableOpacity>
          <TouchableOpacity 
            style={styles.actionButton}
            onPress={() => handleComment(item.id)}
            accessibilityRole="button"
            accessibilityLabel={`Comments, ${describeCount(item.comments_count, 'comment')}`}
          >
            <Ionicons name="chatbubble-outline" size={22} color="#666" />
            <Text style={styles.actionText}>{item.comments_count}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <Stack.Screen 
        options={{
          title: 'Feed',
          headerShadowVisible: false,
        }}
      />

      {loading && !refreshing ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#2E5BDB" />
          <Text style={styles.loadingText} accessibilityLiveRegion="polite">Loading posts...</Text>
        </View>
      ) : (
        <FlatList
          data={posts}
          renderItem={renderPost}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.feedContent}
          showsVerticalScrollIndicator={false}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={['#2E5BDB']}
              tintColor="#2E5BDB"
            />
          }
          onEndReached={() => {
            if (hasOlder) fetchPosts(posts[posts.length - 1].created_at);
          }}
          onEndReachedThreshold={0.5}
          ListFooterComponent={hasOlder
            ? <ActivityIndicator color="#2E5BDB" accessibilityLabel="Loading older posts" />
            : null}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Ionicons name="newspaper-outline" size={64} color="#CCCCCC" />
              <Text style={styles.emptyStateTitle}>No Posts Yet</Text>
              <Text style={styles.emptyStateText}>
                Be the first to share your activity!
              </Text>
            </View>
          }
        />
      )}

      <TouchableOpacity 
        style={styles.fab}
        onPress={() => router.push('/createPost')}
        accessibilityRole="button"
        accessibilityLabel="Create post"
      >
        <Ionicons name="add" size={24} color="#fff" />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: '#666',
  },
  feedContent: {
    padding: 16,
    paddingBottom: 80,
  },
  postCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  postHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  userInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 12,
  },
  avatarPlaceholder: {
    backgroundColor: '#2E5BDB',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  userName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  postDate: {
    fontSize: 14,
    color: '#666',
  },
  activityTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F1FF',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    marginBottom: 12,
  },
  activityText: {
    fontSize: 14,
    color: '#2E5BDB',
    marginLeft: 6,
  },
  postContent: {
    fontSize: 16,
    color: '#333',
    lineHeight: 24,
    marginBottom: 12,
  },
  postImage: {
    width: '100%',
    height: 200,
    borderRadius: 12,
    marginBottom: 12,
  },
  participantsContainer: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  participantsLabel: {
    fontSize: 14,
    color: '#666',
    marginRight: 4,
  },
  participantsList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  participantName: {
    fontSize: 14,
    color: '#2E5BDB',
    fontWeight: '500',
  },
  postActions: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: '#f0f0f0',
    paddingTop: 12,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 24,
    minHeight: 48,
    minWidth: 48,
  },
  actionText: {
    marginLeft: 6,
    fontSize: 14,
    color: '#666',
  },
  separator: {
    height: 16,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 40,
  },
  emptyStateTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginTop: 16,
    marginBottom: 8,
  },
  emptyStateText: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    lineHeight: 24,
  },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#2E5BDB',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
  },
}); 