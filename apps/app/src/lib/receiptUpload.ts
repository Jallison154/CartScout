import { SaveFormat, ImageManipulator } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

/**
 * Takes or picks a receipt photo, shrinks it (faster upload, plenty for reading text),
 * and returns multipart form data ready for POST /api/receipts.
 */
export async function captureReceipt(source: 'camera' | 'library'): Promise<FormData | null> {
  if (source === 'camera' && Platform.OS !== 'web') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Camera access is off. Turn it on in Settings → CartScout, or choose a photo instead.');
  }
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsEditing: false };
  const result = source === 'camera' && Platform.OS !== 'web' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (result.canceled || !result.assets[0]) return null;

  const asset = result.assets[0];
  const ctx = ImageManipulator.manipulate(asset.uri);
  if ((asset.width ?? 0) > 2000) ctx.resize({ width: 2000, height: null });
  const rendered = await ctx.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.82 });

  const form = new FormData();
  if (Platform.OS === 'web') {
    const blob = await (await fetch(saved.uri)).blob();
    form.append('photo', blob, 'receipt.jpg');
  } else {
    form.append('photo', { uri: saved.uri, name: 'receipt.jpg', type: 'image/jpeg' } as unknown as Blob);
  }
  return form;
}
