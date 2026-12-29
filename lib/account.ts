import { supabase } from '@/lib/supabase';

const deletePostImages = async (userId: string) => {
  const bucket = supabase.storage.from('post-images');

  // Files are listed a page at a time, so repeat until the folder is empty
  while (true) {
    const { data: files, error: listError } = await bucket.list(userId);
    if (listError) throw listError;
    if (files.length === 0) return;

    const { data: removed, error: removeError } = await bucket.remove(
      files.map(file => `${userId}/${file.name}`)
    );
    if (removeError) throw removeError;
    if (removed.length === 0) throw new Error('Photos were not deleted');
  }
};

// Permanently deletes the signed-in user's photos, data and login.
export const deleteAccount = async () => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');

  // Photos first: once the account is gone, nobody could delete them
  await deletePostImages(user.id);

  const { error } = await supabase.rpc('delete_account');
  if (error) throw error;
};
