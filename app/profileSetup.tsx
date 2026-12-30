import React, { useState } from 'react';
import { View, Text, StyleSheet, TextInput, Alert, ActivityIndicator, ScrollView, Pressable, Image } from 'react-native';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { saveAvatar } from '@/lib/avatar';
import { pickImage } from '@/lib/images';
import { Button } from '@rneui/themed';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@/components/Icons';

const GENDER_OPTIONS = [
  { id: 'male', label: 'Male' },
  { id: 'female', label: 'Female' }, 
  { id: 'non-binary', label: 'Non-binary'},
  { id: 'undisclosed', label: 'Prefer not to say'}
];

const ProfileSetup = () => {
  const [name, setName] = useState('');
  const [age, setAge] = useState('25');
  const [gender, setGender] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  const isFormValid = name.trim() && gender.trim();

  const choosePhoto = async () => {
    const uri = await pickImage([1, 1]);
    if (uri) setPhoto(uri);
  };

  const handleSubmit = async () => {
    if (!isFormValid) {
      setError('Please fill in all required fields');
      return;
    }

    setLoading(true);
    setError(null);
    
    try {
      console.log('Starting profile creation...');
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      
      if (authError || !user) {
        throw new Error(authError?.message || 'User not authenticated');
      }

      console.log('Creating profile for user:', user.id);
      const { error } = await supabase
        .rpc('create_profile', { name, age: parseInt(age, 10), gender });

      if (error) {
        console.error('Profile creation error:', error);
        throw error;
      }

      // The profile exists now, so a failed photo shouldn't stop them getting in
      if (photo) {
        try {
          await saveAvatar(user.id, photo);
        } catch (photoError) {
          console.error('Profile photo error:', photoError);
          Alert.alert('Photo not saved', 'Your profile was created, but the photo failed to upload. You can add it from your Profile tab.');
        }
      }

      console.log('Profile created successfully, redirecting...');
      router.replace('/(tabs)/home');
    } catch (err) {
      console.error('Profile setup error:', err);
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setLoading(false);
    }
  };

  const GenderOption = ({ option, selected, onSelect }: { option: typeof GENDER_OPTIONS[0], selected: boolean, onSelect: () => void }) => (
    <Pressable 
      style={[styles.genderOption, selected && styles.selectedGenderOption]}
      onPress={onSelect}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
    >
      <Text style={[styles.genderOptionText, selected && styles.selectedGenderOptionText]}>
        {option.label}
      </Text>
    </Pressable>
  );

  return (
    <LinearGradient colors={['#2E3192', '#1A5793']} style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.profileImageContainer}>
          <Pressable
            style={styles.profileImageCircle}
            onPress={choosePhoto}
            disabled={loading}
            accessibilityRole="button"
            accessibilityLabel={photo ? 'Change profile photo' : 'Add profile photo'}
          >
            {photo ? (
              <Image source={{ uri: photo }} style={styles.profileImage} />
            ) : (
              <Ionicons name="person" size={60} color="white" />
            )}
          </Pressable>
          <Text style={styles.photoHint}>
            {photo ? 'Tap to change photo' : 'Tap to add a photo (optional)'}
          </Text>
        </View>

        <View style={styles.formContainer}>
          <View style={styles.inputWrapper}>
            <TextInput
              style={styles.input}
              placeholder="Enter name here"
              placeholderTextColor="#4A4D7A"
              value={name}
              onChangeText={setName}
              autoCapitalize="words"
              accessibilityLabel="Name, required"
            />
          </View>

          <View style={styles.ageContainer}>
            <Text style={styles.label}>Age: {age}</Text>
            <View style={styles.sliderContainer}>
              <TextInput 
                style={styles.input}
                value={age}
                onChangeText={setAge}
                keyboardType="numeric"
                placeholder="Age"
                placeholderTextColor="#4A4D7A"
                accessibilityLabel="Age"
              />
            </View>
          </View>

          <View style={styles.genderContainer}>
            <Text style={styles.label}>Gender</Text>
            <View style={styles.genderOptionsContainer} accessibilityRole="radiogroup" accessibilityLabel="Gender">
              {GENDER_OPTIONS.map((option) => (
                <GenderOption
                  key={option.id}
                  option={option}
                  selected={gender === option.id}
                  onSelect={() => setGender(option.id)}
                />
              ))}
            </View>
          </View>
        </View>

        {error && (
          <Text style={styles.errorText} accessibilityRole="alert" accessibilityLiveRegion="assertive">{error}</Text>
        )}

        <View style={styles.buttonContainer}>
          <Button
            title={loading ? '' : "Create Profile"}
            onPress={handleSubmit}
            loading={loading}
            buttonStyle={[
              styles.button,
              !isFormValid && styles.buttonDisabled
            ]}
            titleStyle={styles.buttonText}
            disabled={loading || !isFormValid}
            accessibilityLabel="Create profile"
          />
        </View>
      </ScrollView>
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    padding: 20,
  },
  profileImageContainer: {
    alignItems: 'center',
    marginTop: 32,
  },
  profileImageCircle: {
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(255,255,255,0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileImage: {
    width: 150,
    height: 150,
    borderRadius: 75,
  },
  photoHint: {
    color: 'white',
    marginTop: 8,
  },
  formContainer: {
    marginTop: 40,
    gap: 24,
  },
  inputWrapper: {
    marginBottom: 15,
  },
  input: {
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderRadius: 12,
    paddingHorizontal: 16,
    fontSize: 16,
    color: '#2E3192',
    minHeight: 56,
  },
  label: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  ageContainer: {
    gap: 8,
  },
  sliderContainer: {
    backgroundColor: 'rgba(255,255,255,0.7)',
    borderRadius: 12,
    padding: 16,
  },
  genderContainer: {
    gap: 8,
  },
  genderOptionsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  genderOption: {
    flex: 1,
    minWidth: '48%',
    backgroundColor: 'rgba(255,255,255,0.15)',
    padding: 12,
    borderRadius: 12,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
  },
  selectedGenderOption: {
    backgroundColor: 'white',
  },
  genderOptionText: {
    color: 'white',
    fontSize: 14,
  },
  selectedGenderOptionText: {
    color: '#2E3192',
  },
  buttonContainer: {
    marginTop: 32,
    marginBottom: 32,
  },
  button: {
    backgroundColor: 'white',
    borderRadius: 16,
    minHeight: 56,
  },
  buttonDisabled: {
    backgroundColor: 'rgba(255,255,255,0.3)',
  },
  buttonText: {
    color: '#2E3192',
    fontSize: 16,
    fontWeight: '600',
  },
  errorText: {
    color: '#B00020',
    textAlign: 'center',
    marginTop: 8,
    backgroundColor: 'white',
    padding: 12,
    borderRadius: 8,
  }
});

export default ProfileSetup;
