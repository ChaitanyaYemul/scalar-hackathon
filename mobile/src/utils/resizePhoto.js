import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

export async function resizePhoto(asset) {
  for (const [limit, quality] of [[720, .72], [480, .58]]) {
    const dimension = asset.width >= asset.height ? 'width' : 'height';
    const actions = asset[dimension] > limit ? [{ resize: { [dimension]: limit } }] : [];
    const result = await manipulateAsync(asset.uri, actions, {
      base64: true, compress: quality, format: SaveFormat.JPEG,
    });
    if (result.base64?.startsWith('/9j/') && result.base64.length <= 899900) {
      return 'data:image/jpeg;base64,' + result.base64;
    }
  }
  throw new Error('This photo could not be saved. Try a different image.');
}
