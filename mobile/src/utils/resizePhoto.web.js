export async function resizePhoto(asset) {
  const image = new Image();
  image.src = asset.uri;
  try {
    await image.decode();
  } catch {
    throw new Error('Your browser could not open this photo. Try a JPEG, PNG, or WebP image.');
  }

  // Expo SDK 52's web manipulator returns PNG data even when asked to save JPEG.
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Photo processing is unavailable in this browser.');

  for (const [limit, quality] of [[720, .72], [480, .58]]) {
    const scale = Math.min(1, limit / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/jpeg', quality);
    if (data.startsWith('data:image/jpeg;base64,/9j/') && data.length <= 900000) return data;
  }
  throw new Error('This photo could not be saved. Try a different image.');
}
