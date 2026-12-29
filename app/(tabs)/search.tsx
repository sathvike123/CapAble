import React, { useState, useEffect, useRef } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  TextInput, 
  ScrollView, 
  TouchableOpacity, 
  Image,
  Pressable,
  ActivityIndicator,
  Animated
} from 'react-native';
import { Ionicons, Feather } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import FriendButton from '@/components/FriendButton';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { RECENT_SEARCHES_KEY } from '@/constants/storageKeys';

interface User {
  id: string;
  name: string;
  age: number;
  gender: string;
}

interface Activity {
  id: string;
  name: string;
  description: string;
  category: string;
  created_by: string;
  is_public: boolean;
  created_at: string;
}

const MAX_RECENT_SEARCHES = 5;

const SearchScreen = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const [userResults, setUserResults] = useState<User[]>([]);
  const [activityResults, setActivityResults] = useState<Activity[]>([]);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const clearButtonOpacity = useRef(new Animated.Value(0)).current;
  const router = useRouter();

  // Load recent searches on mount
  useEffect(() => {
    loadRecentSearches();
  }, []);

  const loadRecentSearches = async () => {
    try {
      const savedSearches = await AsyncStorage.getItem(RECENT_SEARCHES_KEY);
      if (savedSearches) {
        setRecentSearches(JSON.parse(savedSearches));
      }
    } catch (error) {
      console.error('Error loading recent searches:', error);
    }
  };

  const saveRecentSearch = async (query: string) => {
    try {
      const updatedSearches = [
        query,
        ...recentSearches.filter(search => search !== query)
      ].slice(0, MAX_RECENT_SEARCHES);
      
      setRecentSearches(updatedSearches);
      await AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updatedSearches));
    } catch (error) {
      console.error('Error saving recent search:', error);
    }
  };

  // Search shortly after typing stops. When the text changes again, the cleanup
  // makes sure results for the old text are ignored, even if they arrive late.
  useEffect(() => {
    const text = searchQuery.trim();
    if (!text) {
      setUserResults([]);
      setActivityResults([]);
      setLoading(false);
      return;
    }

    let outdated = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const [users, activities] = await Promise.all([
          supabase
            .from('profiles')
            .select('id, name, age, gender')
            .ilike('name', `%${text.replace(/[\\%_]/g, '\\$&')}%`)
            .limit(5),
          supabase.rpc('search_activities', { search_query: text }),
        ]);
        if (outdated) return;
        if (users.error) throw users.error;
        if (activities.error) throw activities.error;

        setUserResults(users.data || []);
        setActivityResults(activities.data || []);
      } catch (error) {
        if (outdated) return;
        console.error('Search error:', error);
        setUserResults([]);
        setActivityResults([]);
      }
      setLoading(false);
    }, 300);

    return () => {
      outdated = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  const handleSearchSubmit = async () => {
    if (searchQuery.trim()) {
      await saveRecentSearch(searchQuery.trim());
    }
  };

  const handleUserSelect = async (user: User) => {
    await saveRecentSearch(user.name);
    handleUserPress(user);
  };

  // Function to remove recent search
  const removeRecentSearch = async (search: string) => {
    try {
      const updatedSearches = recentSearches.filter(item => item !== search);
      setRecentSearches(updatedSearches);
      await AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updatedSearches));
    } catch (error) {
      console.error('Error removing recent search:', error);
    }
  };

  const handleUserPress = (user: User) => {
    router.push({
      pathname: '/searchProfileView',
      params: { userId: user.id }
    });
  };

  useEffect(() => {
    Animated.timing(clearButtonOpacity, {
      toValue: searchQuery.length > 0 ? 1 : 0,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [searchQuery]);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Search</Text>
      
      {/* Search Bar */}
      <View style={styles.searchBarContainer}>
        <Feather name="search" size={20} color="#666" style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search activities or users"
          placeholderTextColor="#999"
          value={searchQuery}
          onChangeText={setSearchQuery}
          onSubmitEditing={handleSearchSubmit}
          returnKeyType="search"
        />
        <Animated.View style={{ opacity: clearButtonOpacity }}>
          <TouchableOpacity 
            onPress={() => setSearchQuery('')}
            style={styles.clearButton}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="close-circle" size={20} color="#666" />
          </TouchableOpacity>
        </Animated.View>
      </View>

      <ScrollView style={styles.contentContainer}>
        {/* Loading Indicator */}
        {loading && <ActivityIndicator size="large" color="#007AFF" style={styles.loadingIndicator} />}

        {/* No Matches Found */}
        {!loading && searchQuery && userResults.length === 0 && activityResults.length === 0 && (
          <Text style={styles.noMatchesText}>No matches found</Text>
        )}

        {/* Recent Searches Section */}
        {!searchQuery && (
          <>
            <Text style={styles.sectionTitle}>Recent Searches</Text>
            {recentSearches.map((search, index) => (
              <TouchableOpacity 
                key={index} 
                style={styles.recentSearchItem}
                onPress={() => setSearchQuery(search)}
              >
                <View style={styles.recentSearchLeft}>
                  <Ionicons name="time-outline" size={20} color="#666" />
                  <Text style={styles.recentSearchText}>{search}</Text>
                </View>
                <TouchableOpacity 
                  onPress={() => removeRecentSearch(search)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Ionicons name="close" size={20} color="#666" />
                </TouchableOpacity>
              </TouchableOpacity>
            ))}
          </>
        )}

        {/* Search Results */}
        {searchQuery && (
          <>
            {/* Users Section */}
            {userResults.length > 0 && (
              <>
                <Text style={styles.resultsSectionTitle}>People</Text>
                {userResults.map((user) => (
                  <TouchableOpacity
                    key={user.id}
                    style={styles.userCard}
                    onPress={() => handleUserSelect(user)}
                  >
                    <View style={styles.userInfo}>
                      <Text style={styles.userName}>{user.name}</Text>
                      <Text style={styles.userAge}>{user.age} years old</Text>
                    </View>
                    <FriendButton userId={user.id} />
                  </TouchableOpacity>
                ))}
              </>
            )}

            {/* Activities Section */}
            {activityResults.length > 0 && (
              <>
                <Text style={styles.resultsSectionTitle}>Activities</Text>
                {activityResults.map((activity) => (
                  <TouchableOpacity
                    key={activity.id}
                    style={styles.activityCard}
                    onPress={() => router.push(`/activityView?id=${activity.id}`)}
                  >
                    <View style={styles.activityInfo}>
                      <Text style={styles.activityName}>{activity.name}</Text>
                      <Text style={styles.activityDescription} numberOfLines={2}>
                        {activity.description}
                      </Text>
                      <View style={styles.activityMeta}>
                        <View style={styles.categoryBadge}>
                          <Text style={styles.categoryText}>{activity.category}</Text>
                        </View>
                      </View>
                    </View>
                  </TouchableOpacity>
                ))}
              </>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
    paddingTop: 60,
  },
  title: {
    fontSize: 34,
    fontWeight: 'bold',
    marginBottom: 20,
    paddingHorizontal: 16,
  },
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F2F2F2',
    marginHorizontal: 16,
    paddingHorizontal: 16,
    borderRadius: 12,
    height: 50,
    marginBottom: 20,
  },
  searchIcon: {
    marginRight: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    color: '#000',
  },
  clearButton: {
    padding: 4,
  },
  contentContainer: {
    flex: 1,
    paddingHorizontal: 16,
  },
  loadingIndicator: {
    marginVertical: 20,
  },
  noMatchesText: {
    textAlign: 'center',
    fontSize: 16,
    color: '#666',
    marginVertical: 20,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 16,
  },
  recentSearchItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
    paddingHorizontal: 16,
    backgroundColor: '#F8F8F8',
    marginBottom: 8,
    borderRadius: 12,
  },
  recentSearchLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  recentSearchText: {
    marginLeft: 12,
    fontSize: 16,
    color: '#333',
  },
  userCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  userInfo: {
    flex: 1,
  },
  userName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#000',
  },
  userAge: {
    fontSize: 14,
    color: '#666',
    marginTop: 2,
  },
  resultsSectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginTop: 20,
    marginBottom: 12,
    color: '#333',
  },
  activityCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E0E0E0',
  },
  activityInfo: {
    flex: 1,
  },
  activityName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#000',
    marginBottom: 4,
  },
  activityDescription: {
    fontSize: 14,
    color: '#666',
    marginBottom: 8,
  },
  activityMeta: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  categoryBadge: {
    backgroundColor: '#F0F0F0',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  categoryText: {
    fontSize: 12,
    color: '#666',
    fontWeight: '500',
  },
});

export default SearchScreen; 