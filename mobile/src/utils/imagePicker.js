import * as ImagePicker from 'expo-image-picker';
import { resizePhoto } from './resizePhoto';

export async function choosePhoto(source) {
  const options = { mediaTypes: ['images'], allowsEditing: true, aspect: [1,1], quality: .75 };
  if (source === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
    throw new Error('Allow camera access to take your profile photo.');
  }
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled) return null;
  return await resizePhoto(result.assets[0]);
}
