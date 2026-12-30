import React, { useState, useEffect } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  TextInput, 
  TouchableOpacity, 
  ScrollView, 
  Image, 
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform
} from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@/components/Icons';
import { supabase } from '@/lib/supabase';
import { getActivityIcon } from '@/constants/activityIcons';
import { pickImage, uploadImage } from '@/lib/images';

interface Friend {
  id: string;
  name: string;
}

interface Activity {
  id: string;
  name: string;
  category: string;
}

export default function CreatePostScreen() {
  const router = useRouter();
  const [content, setContent] = useState('');
  const [image, setImage] = useState<string | null>(null);
  const [selectedActivity, setSelectedActivity] = useState<Activity | null>(null);
  const [selectedFriends, setSelectedFriends] = useState<Friend[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [showActivities, setShowActivities] = useState(false);
  const [showFriends, setShowFriends] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [loadingFriends, setLoadingFriends] = useState(false);

  useEffect(() => {
    fetchActivities();
    fetchFriends();
  }, []);

  const fetchActivities = async () => {
    setLoadingActivities(true);
    try {
      const { data, error } = await supabase
        .from('activities')
        .select('id, name, category')
        .order('name');

      if (error) throw error;
      setActivities(data || []);
    } catch (error) {
      console.error('Error fetching activities:', error);
    } finally {
      setLoadingActivities(false);
    }
  };

  const fetchFriends = async () => {
    setLoadingFriends(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data, error } = await supabase
        .from('friendships')
        .select(`
          user2:user2_id (id, name),
          user1:user1_id (id, name)
        `)
        .or(`user1_id.eq.${user.id},user2_id.eq.${user.id}`);

      if (error) throw error;

      const friendsList: Friend[] = (data || []).map((friendship: any) => {
        const friend = friendship.user1.id === user.id ? friendship.user2 : friendship.user1;
        return {
          id: friend.id,
          name: friend.name
        };
      });

      setFriends(friendsList);
    } catch (error) {
      console.error('Error fetching friends:', error);
    } finally {
      setLoadingFriends(false);
    }
  };

  const choosePhoto = async () => {
    const uri = await pickImage([4, 3]);
    if (uri) setImage(uri);
  };

  const toggleFriendSelection = (friend: Friend) => {
    setSelectedFriends(prev => {
      const isSelected = prev.some(f => f.id === friend.id);
      if (isSelected) {
        return prev.filter(f => f.id !== friend.id);
      } else {
        return [...prev, friend];
      }
    });
  };

  const handleSubmit = async () => {
    if (!content.trim()) {
      Alert.alert('Error', 'Please enter some content for your post');
      return;
    }

    setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        Alert.alert('Error', 'You must be logged in to create a post');
        return;
      }

      let imageUrl: string | null = null;
      if (image) {
        try {
          imageUrl = await uploadImage(image, user.id, { kind: 'post', width: 1080 });
        } catch (error) {
          console.error('Error uploading image:', error);
          Alert.alert(
            'Photo not uploaded',
            "Your post hasn't been shared. Try again, or remove the photo to post without it."
          );
          return;
        }
      }

      // Create the post
      const { data: post, error: postError } = await supabase
        .from('posts')
        .insert({
          user_id: user.id,
          content: content.trim(),
          image_url: imageUrl,
          activity_id: selectedActivity?.id || null,
          created_at: new Date().toISOString(),
          likes_count: 0,
          comments_count: 0
        })
        .select()
        .single();

      if (postError) throw postError;

      // Add participants if any. The post is already saved, so a failure here must
      // not ask the user to try again, or they would post twice.
      let taggingFailed = false;
      if (selectedFriends.length > 0 && post) {
        const participants = selectedFriends.map(friend => ({
          post_id: post.id,
          user_id: friend.id,
          created_at: new Date().toISOString()
        }));

        const { error: participantsError } = await supabase
          .from('post_participants')
          .insert(participants);

        if (participantsError) {
          console.error('Error tagging friends:', participantsError);
          taggingFailed = true;
        }
      }

      Alert.alert(
        'Success',
        taggingFailed
          ? "Your post was shared, but we couldn't tag your friends."
          : 'Your post has been created!',
        [
          {
            text: 'OK',
            onPress: () => router.push('/feed')
          }
        ]
      );
    } catch (error) {
      console.error('Error creating post:', error);
      Alert.alert('Error', 'Failed to create post. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView 
      style={styles.container} 
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}
    >
      <Stack.Screen 
        options={{
          title: 'Create Post',
          headerShadowVisible: false,
        }}
      />

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.contentContainer}>
        <TextInput
          style={styles.contentInput}
          placeholder="What's on your mind?"
          placeholderTextColor="#6B6B6B"
          multiline
          value={content}
          onChangeText={setContent}
          autoFocus
          accessibilityLabel="Post text"
        />

        {image && (
          <View style={styles.imagePreviewContainer}>
            <Image
              source={{ uri: image }}
              style={styles.imagePreview}
              accessible
              accessibilityRole="image"
              accessibilityLabel="Photo attached to your post"
            />
            <TouchableOpacity 
              style={styles.removeImageButton}
              onPress={() => setImage(null)}
              accessibilityRole="button"
              accessibilityLabel="Remove photo"
            >
              <Ionicons name="close-circle" size={24} color="#fff" />
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.optionsContainer}>
          <TouchableOpacity 
            style={styles.optionButton}
            onPress={choosePhoto}
            accessibilityRole="button"
          >
            <Ionicons name="image" size={24} color="#2E5BDB" />
            <Text style={styles.optionText}>Add Photo</Text>
          </TouchableOpacity>

          <TouchableOpacity 
            style={styles.optionButton}
            onPress={() => setShowActivities(!showActivities)}
            accessibilityRole="button"
            accessibilityLabel={selectedActivity ? `Activity, ${selectedActivity.name}` : 'Add activity'}
            accessibilityState={{ expanded: showActivities }}
          >
            <Ionicons name="fitness" size={24} color="#2E7D32" />
            <Text style={styles.optionText}>
              {selectedActivity ? selectedActivity.name : 'Add Activity'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity 
            style={styles.optionButton}
            onPress={() => setShowFriends(!showFriends)}
            accessibilityRole="button"
            accessibilityLabel={selectedFriends.length > 0
              ? `Tagged friends: ${selectedFriends.map(friend => friend.name).join(', ')}`
              : 'Tag friends'}
            accessibilityState={{ expanded: showFriends }}
          >
            <Ionicons name="people" size={24} color="#FF9800" />
            <Text style={styles.optionText}>
              {selectedFriends.length > 0 
                ? `${selectedFriends.length} Friend${selectedFriends.length > 1 ? 's' : ''}` 
                : 'Tag Friends'}
            </Text>
          </TouchableOpacity>
        </View>

        {showActivities && (
          <View style={styles.selectionContainer}>
            <Text style={styles.selectionTitle} accessibilityRole="header">Select Activity</Text>
            {loadingActivities ? (
              <ActivityIndicator size="small" color="#2E5BDB" accessibilityLabel="Loading" />
            ) : (
              <ScrollView style={styles.selectionList}>
                {activities.map(activity => (
                  <TouchableOpacity
                    key={activity.id}
                    style={[
                      styles.selectionItem,
                      selectedActivity?.id === activity.id && styles.selectedItem
                    ]}
                    onPress={() => {
                      setSelectedActivity(activity);
                      setShowActivities(false);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={activity.name}
                    accessibilityState={{ selected: selectedActivity?.id === activity.id }}
                  >
                    <Ionicons 
                      name={getActivityIcon(activity.category)} 
                      size={20} 
                      color={selectedActivity?.id === activity.id ? '#fff' : '#2E5BDB'} 
                    />
                    <Text 
                      style={[
                        styles.selectionItemText,
                        selectedActivity?.id === activity.id && styles.selectedItemText
                      ]}
                    >
                      {activity.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
          </View>
        )}

        {showFriends && (
          <View style={styles.selectionContainer}>
            <Text style={styles.selectionTitle} accessibilityRole="header">Tag Friends</Text>
            {loadingFriends ? (
              <ActivityIndicator size="small" color="#2E5BDB" accessibilityLabel="Loading" />
            ) : (
              <ScrollView style={styles.selectionList}>
                {friends.length > 0 ? (
                  friends.map(friend => (
                    <TouchableOpacity
                      key={friend.id}
                      style={[
                        styles.selectionItem,
                        selectedFriends.some(f => f.id === friend.id) && styles.selectedItem
                      ]}
                      onPress={() => toggleFriendSelection(friend)}
                      accessibilityRole="checkbox"
                      accessibilityLabel={friend.name}
                      accessibilityState={{ checked: selectedFriends.some(f => f.id === friend.id) }}
                    >
                      <View style={styles.friendAvatar}>
                        <Text style={styles.friendInitial}>{friend.name[0]}</Text>
                      </View>
                      <Text 
                        style={[
                          styles.selectionItemText,
                          selectedFriends.some(f => f.id === friend.id) && styles.selectedItemText
                        ]}
                      >
                        {friend.name}
                      </Text>
                      {selectedFriends.some(f => f.id === friend.id) && (
                        <Ionicons name="checkmark-circle" size={20} color="#fff" />
                      )}
                    </TouchableOpacity>
                  ))
                ) : (
                  <Text style={styles.noItemsText}>No friends found</Text>
                )}
              </ScrollView>
            )}
          </View>
        )}
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity 
          style={[styles.postButton, !content.trim() && styles.postButtonDisabled]}
          onPress={handleSubmit}
          disabled={!content.trim() || loading}
          accessibilityRole="button"
          accessibilityLabel="Post"
          accessibilityState={{ busy: loading }}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.postButtonText}>Post</Text>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  scrollView: {
    flex: 1,
  },
  contentContainer: {
    padding: 16,
  },
  contentInput: {
    fontSize: 18,
    color: '#333',
    minHeight: 120,
    textAlignVertical: 'top',
    marginBottom: 16,
  },
  imagePreviewContainer: {
    position: 'relative',
    marginBottom: 16,
  },
  imagePreview: {
    width: '100%',
    height: 200,
    borderRadius: 12,
  },
  removeImageButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 24,
    padding: 12,
  },
  optionsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#f0f0f0',
    paddingTop: 16,
    marginBottom: 16,
  },
  optionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    minHeight: 48,
  },
  optionText: {
    marginLeft: 8,
    fontSize: 14,
    color: '#666',
  },
  selectionContainer: {
    backgroundColor: '#f5f5f5',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
  },
  selectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 12,
  },
  selectionList: {
    maxHeight: 200,
  },
  selectionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    backgroundColor: '#fff',
    borderRadius: 8,
    marginBottom: 8,
  },
  selectedItem: {
    backgroundColor: '#2E5BDB',
  },
  selectionItemText: {
    flex: 1,
    fontSize: 16,
    color: '#333',
    marginLeft: 12,
  },
  selectedItemText: {
    color: '#fff',
  },
  friendAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#E8F1FF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  friendInitial: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2E5BDB',
  },
  noItemsText: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    padding: 16,
  },
  footer: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#f0f0f0',
  },
  postButton: {
    backgroundColor: '#2E5BDB',
    borderRadius: 24,
    padding: 12,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
  },
  postButtonDisabled: {
    backgroundColor: '#B0B0B0',
  },
  postButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
}); 