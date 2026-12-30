import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { Button, Input } from '@rneui/themed';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';

// Opened by the link in the password reset email.
const ResetPasswordScreen = () => {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const router = useRouter();
  const [linkStatus, setLinkStatus] = useState<'checking' | 'valid' | 'invalid'>('checking');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const checkLink = async () => {
      if (!code) {
        setLinkStatus('invalid');
        return;
      }
      setLinkStatus('checking');
      try {
        // Signs the user in. Only works once, on the phone that asked for the link.
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) throw error;
        setLinkStatus('valid');
      } catch (error) {
        console.error('Reset link error:', error);
        setLinkStatus('invalid');
      }
    };
    checkLink();
  }, [code]);

  const savePassword = async () => {
    if (!password) {
      Alert.alert('Error', 'Please enter a new password');
      return;
    }
    if (password !== confirmPassword) {
      Alert.alert('Error', 'Passwords do not match');
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;

      // Sign out other devices, in case someone else knew the old password
      const { error: signOutError } = await supabase.auth.signOut({ scope: 'others' });
      if (signOutError) console.error('Error signing out other devices:', signOutError);

      Alert.alert('Password changed', "You're now signed in with your new password.");
      router.replace('/');
    } catch (error: any) {
      console.error('Password update error:', error);
      Alert.alert('Error', error.message || 'Failed to change password');
    } finally {
      setSaving(false);
    }
  };

  if (linkStatus === 'checking') {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color="#2E3192" accessibilityLabel="Checking your reset link" />
      </View>
    );
  }

  if (linkStatus === 'invalid') {
    return (
      <View style={styles.container}>
        <Text style={styles.title} accessibilityRole="header">This link doesn't work</Text>
        <Text style={styles.message}>
          It may have expired or already been used, or it was requested on another phone. Ask for a new one from the sign-in screen.
        </Text>
        <Button
          title="Back to sign in"
          onPress={() => router.replace('/authentication')}
          buttonStyle={styles.button}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title} accessibilityRole="header">Choose a new password</Text>
      <Input
        placeholder="New password"
        onChangeText={setPassword}
        value={password}
        secureTextEntry
        disabled={saving}
        accessibilityLabel="New password"
        placeholderTextColor="#6B6B6B"
      />
      <Input
        placeholder="Confirm new password"
        onChangeText={setConfirmPassword}
        value={confirmPassword}
        secureTextEntry
        disabled={saving}
        accessibilityLabel="Confirm new password"
        placeholderTextColor="#6B6B6B"
      />
      <Button
        title="Save password"
        onPress={savePassword}
        loading={saving}
        disabled={saving}
        buttonStyle={styles.button}
        accessibilityLabel="Save password"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
    backgroundColor: '#fff',
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
    textAlign: 'center',
    marginBottom: 16,
  },
  message: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    marginBottom: 24,
  },
  button: {
    backgroundColor: '#2E3192',
    borderRadius: 8,
    paddingVertical: 12,
  },
});

export default ResetPasswordScreen;
