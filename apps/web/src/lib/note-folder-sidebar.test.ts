import assert from "node:assert/strict";
import test from "node:test";
import type { FolderEntry } from "@miyulabmd/shared";

import {
  folderFocusPath,
  nextFocusId,
  noteTreeAnchor,
  noteTreeHref,
  readNoteFolderTreeOpen,
  sortTreeEntries,
  writeNoteFolderTreeOpen,
} from "./note-folder-sidebar.ts";

test("a missing folder id stays hidden even for a drive owner", () => {
  for (const folderId of [null, ""]) {
    assert.deepEqual(
      noteTreeAnchor(
        { crumbs: [{ id: "private" }], folderId, ownerId: "alice" },
        "alice",
      ),
      { status: "hidden" },
    );
  }
});

test("sortTreeEntries groups folders first and keeps note order", () => {
  const entries: FolderEntry[] = [
    { id: "b", title: "仕様書", type: "note", updatedAt: 2 },
    {
      id: "z",
      name: "z",
      parentId: null,
      type: "folder",
      updatedAt: 1,
    },
    { id: "a", title: "定例", type: "note", updatedAt: 4 },
    {
      id: "af",
      name: "a",
      parentId: null,
      type: "folder",
      updatedAt: 1,
    },
  ];
  assert.deepEqual(
    sortTreeEntries(entries).map((entry) =>
      entry.type === "folder" ? entry.name : entry.title,
    ),
    ["a", "z", "仕様書", "定例"],
  );
});

test("the note tree starts at the drive root when the viewer owns it", () => {
  assert.deepEqual(
    noteTreeAnchor(
      {
        crumbs: [{ id: "f-meetings" }],
        folderId: "f-meetings",
        ownerId: "alice",
        ownerKind: "user",
      },
      "alice",
    ),
    { status: "my-drive" },
  );
  assert.deepEqual(
    noteTreeAnchor(
      {
        crumbs: [{ id: "f-shared" }],
        folderId: "f-shared",
        ownerId: "drive-1",
        ownerKind: "shared_drive",
      },
      "alice",
    ),
    { driveId: "drive-1", status: "shared-drive" },
  );
});

test("a guest of a private parent starts at the highest visible folder", () => {
  assert.deepEqual(
    noteTreeAnchor(
      {
        crumbs: [{ id: "leaf" }],
        folderId: "leaf",
        ownerId: "alice",
        ownerKind: "user",
      },
      "bob",
    ),
    { folderId: "leaf", status: "visible-top" },
  );
  assert.deepEqual(
    noteTreeAnchor({ crumbs: [], folderId: null, ownerId: "alice" }, "bob"),
    { status: "hidden" },
  );
});

test("folderFocusPath expands down to the open note and skips the root", () => {
  assert.deepEqual(
    folderFocusPath("root", [{ id: "f-meetings" }, { id: "f-2024" }], "f-2024"),
    ["f-meetings", "f-2024"],
  );
  assert.deepEqual(folderFocusPath("root", [], "root"), []);
  assert.deepEqual(folderFocusPath("root", [], null), []);
});

test("nextFocusId names the row a listing must load to reach the open note", () => {
  const crumbs = [{ id: "f-meetings" }, { id: "f-2024" }];
  assert.equal(
    nextFocusId("root", "root", crumbs, "f-2024", "n-child"),
    "f-meetings",
  );
  assert.equal(
    nextFocusId("f-meetings", "root", crumbs, "f-2024", "n-child"),
    "f-2024",
  );
  assert.equal(
    nextFocusId("f-2024", "root", crumbs, "f-2024", "n-child"),
    "n-child",
  );
  assert.equal(nextFocusId("root", "root", [], "root", "n-root"), "n-root");
  assert.equal(nextFocusId("other", "root", crumbs, "f-2024", "n-child"), null);
});

test("noteTreeHref keeps edit mode and drops a line number", () => {
  assert.equal(noteTreeHref("n-spec", "edit"), "/n/n-spec?mode=edit");
  assert.equal(noteTreeHref("n-spec", null), "/n/n-spec");
  assert.equal(noteTreeHref("n-spec", "preview"), "/n/n-spec");
});

test("note folder tree open state round-trips through localStorage", () => {
  const data = new Map<string, string>();
  const previous = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  } as Storage;
  try {
    assert.equal(readNoteFolderTreeOpen(), false);
    writeNoteFolderTreeOpen(true);
    assert.equal(readNoteFolderTreeOpen(), true);
    writeNoteFolderTreeOpen(false);
    assert.equal(readNoteFolderTreeOpen(), false);
  } finally {
    globalThis.localStorage = previous;
  }
});

test("note folder tree open state stays closed when storage throws", () => {
  const previous = globalThis.localStorage;
  globalThis.localStorage = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
  } as unknown as Storage;
  try {
    assert.equal(readNoteFolderTreeOpen(), false);
    assert.doesNotThrow(() => writeNoteFolderTreeOpen(true));
  } finally {
    globalThis.localStorage = previous;
  }
});
