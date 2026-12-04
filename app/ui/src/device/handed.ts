/** A device view's picture, and the last one handed between its views in a window. */
export type Picture = VideoFrame | ImageBitmap;

// A view's last frame, handed to its device's next view in this window, so a move to another place shows it at once, not
// Starting up (D107). Taken only within a second, so a view opened later never shows an old frame as live.
// shortcut: one frame per device stays held until its next view, or for good if none comes; fine at a few devices.
export const handed = new Map<string, { picture: Picture; rot: number; turn: number; at: number }>();
export const take = (id: string | undefined) => {
  const was = id === undefined ? undefined : handed.get(id);
  if (!was || id === undefined) return undefined;
  handed.delete(id);
  if (performance.now() - was.at < 1000) return was;
  was.picture.close();
  return undefined;
};
export const sizeOf = (picture: Picture) => (picture instanceof VideoFrame ? { w: picture.displayWidth, h: picture.displayHeight } : { w: picture.width, h: picture.height });
