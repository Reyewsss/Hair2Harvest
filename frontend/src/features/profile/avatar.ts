// The signed-in user's profile photo: loaded once, shared by the sidebar and the profile page.
import { useEffect, useSyncExternalStore } from "react";
import { api } from "@/lib/api";

const SIZE = 256; // pixels, square
const MAX_FILE_BYTES = 10 * 1024 * 1024;

let current: { userId?: string; image: string | null } = { image: null };
const listeners = new Set<() => void>();
const set = (userId: string | undefined, image: string | null) => {
  current = { userId, image };
  listeners.forEach((l) => l());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useAvatar(userId?: string) {
  const state = useSyncExternalStore(subscribe, () => current);
  useEffect(() => {
    if (!userId || current.userId === userId) return;
    set(userId, null); // never show the previous person's photo while loading
    api<{ avatar: string | null }>("/auth/avatar")
      .then((r) => {
        if (current.userId === userId) set(userId, r.avatar);
      })
      .catch(() => {});
  }, [userId]);
  return state.userId === userId ? state.image : null;
}

/** Crops the middle square and shrinks it, so only a small JPEG is ever uploaded. */
async function toSquareJpeg(file: File) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("That file couldn't be read as a picture.");
  });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff"; // JPEG has no transparency
  context.fillRect(0, 0, SIZE, SIZE);
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

export async function uploadAvatar(userId: string, file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Choose a JPG, PNG or WebP picture.");
  if (file.size > MAX_FILE_BYTES) throw new Error("Choose a picture of 10 MB or less.");
  const image = await toSquareJpeg(file);
  await api("/auth/avatar", { method: "PUT", body: { image } });
  set(userId, image);
}

export async function removeAvatar(userId: string) {
  await api("/auth/avatar", { method: "DELETE" });
  set(userId, null);
}
