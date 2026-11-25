import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';

export async function chooseImageDataUrl(): Promise<string | null> {
  try {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: false, base64: true, quality: 0.72 });
    if (result.canceled) return null;
    const asset = result.assets[0];
    if (!asset?.base64) return null;
    const mime = asset.mimeType === 'image/png' || asset.mimeType === 'image/webp' ? asset.mimeType : 'image/jpeg';
    const dataUrl = `data:${mime};base64,${asset.base64}`;
    if (dataUrl.length > 5_500_000) {
      Alert.alert('Image too large', 'Choose a screenshot smaller than 4 MB.');
      return null;
    }
    return dataUrl;
  } catch {
    Alert.alert('Image unavailable', 'Could not open your photo library. Check the app’s photo permissions and try again.');
    return null;
  }
}
