import { supabase } from '@/lib/supabase';
import { uploadImage } from '@/lib/images';

// Sets the user's profile photo, or removes it when uri is null.
// Returns the new photo's URL.
export const saveAvatar = async (userId: string, uri: string | null, previousUrl?: string | null) => {
  const avatarUrl = uri ? await uploadImage(uri, userId, { kind: 'avatar', width: 400 }) : null;

  const { error } = await supabase
    .from('profiles')
    .update({ avatar_url: avatarUrl })
    .eq('id', userId)
    .select('id')
    .single();
  if (error) throw error;

  // The new photo is saved, so failing to tidy up the old file isn't an error
  const previousFile = previousUrl?.split(`/post-images/${userId}/`)[1];
  if (previousFile) {
    const { error: removeError } = await supabase.storage
      .from('post-images')
      .remove([`${userId}/${previousFile}`]);
    if (removeError) console.error('Error removing old profile photo:', removeError);
  }

  return avatarUrl;
};
