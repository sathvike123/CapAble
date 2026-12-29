import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { decode } from 'base64-arraybuffer';
import { supabase } from '@/lib/supabase';

// Returns the chosen photo's location on the phone, or null if cancelled.
export const pickImage = async (aspect: [number, number]) => {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    allowsEditing: true,
    aspect,
    quality: 0.8,
  });
  return result.canceled ? null : result.assets[0].uri;
};

// Uploads to the user's own folder and returns the public URL. All images share
// one bucket so that deleting an account can find and remove every one of them.
export const uploadImage = async (
  uri: string,
  userId: string,
  { kind, width }: { kind: 'post' | 'avatar'; width: number }
) => {
  // Resize and compress the image
  const resized = await manipulateAsync(
    uri,
    [{ resize: { width } }],
    { compress: 0.7, format: SaveFormat.JPEG, base64: true }
  );
  if (!resized.base64) throw new Error('Failed to process image');

  const bucket = supabase.storage.from('post-images');
  const filePath = `${userId}/${kind}-${Date.now()}.jpg`;
  const { error } = await bucket.upload(filePath, decode(resized.base64), {
    contentType: 'image/jpeg',
  });
  if (error) throw error;

  return bucket.getPublicUrl(filePath).data.publicUrl;
};
