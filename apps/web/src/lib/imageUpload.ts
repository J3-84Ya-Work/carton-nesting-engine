/** longest edge sent to the vision model — beyond this adds cost, not accuracy */
const MAX_EDGE = 2576;

/** a user's picture -> base64 PNG/JPEG small enough to send */
export async function imageForUpload(file: File): Promise<{ image: string; mediaType: 'image/png' | 'image/jpeg' }> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('The browser could not read that picture.');
  });
  const k = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bitmap.width * k));
  c.height = Math.max(1, Math.round(bitmap.height * k));
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff'; // transparent line art would otherwise go black as JPEG
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bitmap, 0, 0, c.width, c.height);
  bitmap.close();
  // PNG keeps thin die lines crisp; photos that come out huge fall back to JPEG
  let url = c.toDataURL('image/png');
  const mediaType = url.length > 6_000_000 ? 'image/jpeg' : 'image/png';
  if (mediaType === 'image/jpeg') url = c.toDataURL('image/jpeg', 0.9);
  return { image: url.slice(url.indexOf(',') + 1), mediaType };
}
