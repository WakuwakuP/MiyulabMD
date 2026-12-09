import type { FolderEntry, FolderEntryFolder } from "@miyulabmd/shared";

import { compareSchemeFolders } from "./scheme-sort.ts";

export type NoteTreeAnchor =
  | { status: "hidden" }
  | { status: "my-drive" }
  | { driveId: string; status: "shared-drive" }
  | { folderId: string; status: "visible-top" };

/**
 * Where the note-page tree starts. Owners and shared-drive members begin at
 * the drive root. A viewer who cannot see that root starts at the highest
 * discoverable folder. A note with no visible folder stays closed.
 */
export function noteTreeAnchor(
  note: {
    crumbs: readonly { id: string }[];
    folderId: string | null;
    ownerId: string;
    ownerKind?: "user" | "shared_drive";
  },
  viewerId: string | null,
): NoteTreeAnchor {
  if (!note.folderId) {
    return { status: "hidden" };
  }
  if (note.ownerKind === "shared_drive") {
    return { driveId: note.ownerId, status: "shared-drive" };
  }
  if (viewerId && viewerId === note.ownerId) {
    return { status: "my-drive" };
  }
  return {
    folderId: note.crumbs[0]?.id ?? note.folderId,
    status: "visible-top",
  };
}

/**
 * Folder ids to expand so the open note is on screen. The drive root itself
 * is already the listing, so it is not expanded again.
 */
export function folderFocusPath(
  rootId: string,
  crumbs: readonly { id: string }[],
  folderId: string | null,
): string[] {
  if (!folderId || folderId === rootId) {
    return [];
  }
  const ids = crumbs.map((crumb) => crumb.id);
  if (!ids.includes(folderId)) {
    ids.push(folderId);
  }
  return ids.filter((id) => id !== rootId);
}

const TREE_OPEN_KEY = "miyulabmd:note-folder-tree";

export function readNoteFolderTreeOpen(): boolean {
  try {
    return localStorage.getItem(TREE_OPEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeNoteFolderTreeOpen(open: boolean): void {
  try {
    localStorage.setItem(TREE_OPEN_KEY, open ? "1" : "0");
  } catch {
    // localStorage が使えない環境では開閉を記憶しない。
  }
}

/** Folders first (scheme order), then notes in the listing order. */
export function sortTreeEntries(
  entries: readonly FolderEntry[],
): FolderEntry[] {
  const folders: FolderEntryFolder[] = [];
  const notes: FolderEntry[] = [];
  for (const entry of entries) {
    if (entry.type === "folder") {
      folders.push(entry);
    } else {
      notes.push(entry);
    }
  }
  folders.sort(compareSchemeFolders);
  return [...folders, ...notes];
}
