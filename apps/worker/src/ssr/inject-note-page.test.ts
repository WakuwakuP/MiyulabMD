import assert from "node:assert/strict";
import { test } from "node:test";
import type { Note } from "@miyulabmd/shared";
import {
  injectNotePage,
  isPublicGuestCacheable,
  jsonForScript,
  notePageId,
} from "./inject-note-page.ts";

function sampleNote(overrides: Partial<Note> = {}): Note {
  return {
    access: {
      effectiveReadScope: "public",
      effectiveWriteScope: "self",
      flags: {
        canAdmin: false,
        canEdit: false,
        canView: true,
      },
      grants: [],
      inherit: false,
      readScope: "public",
      source: "note",
      sourceFolder: null,
      writeScope: "self",
    },
    alias: null,
    articleMeta: {},
    createdAt: 0,
    crumbs: [],
    editLocked: false,
    folder: "",
    folderId: null,
    id: "note-1",
    markdown: "# Hello\n\n<script>alert(1)</script>",
    ownerId: "owner-1",
    permission: "locked",
    shortId: "abc123",
    title: "Hello",
    updatedAt: 0,
    ...overrides,
  };
}

test("notePageId reads /n and /s ids", () => {
  assert.equal(
    notePageId("/n/6d6859b4-e763-4fa3-bdc4-0614d094d238"),
    "6d6859b4-e763-4fa3-bdc4-0614d094d238",
  );
  assert.equal(notePageId("/s/abc123"), "abc123");
  assert.equal(notePageId("/n/abc123/"), "abc123");
  assert.equal(notePageId("/n/"), null);
  assert.equal(notePageId("/"), null);
});

test("injectNotePage writes bootstrap outside #root and escapes script", () => {
  const html = injectNotePage(
    '<html><head><title>MiyulabMD</title></head><body><div id="root"></div></body></html>',
    sampleNote(),
    '<h1 id="user-content-hello">Hello</h1>',
  );
  assert.match(html, /<title>Hello · MiyulabMD<\/title>/);
  assert.match(html, /id="ssr-preview"/);
  assert.match(html, /class="document-view-shell"/);
  assert.match(
    html,
    /class="markdown-preview document-prose document-view-column"/,
  );
  assert.match(html, /id="note-bootstrap"/);
  assert.doesNotMatch(html, /id="og-bootstrap"/);
  assert.match(html, /user-content-hello/);
  const rootAt = html.indexOf('<div id="root"></div>');
  const ssrAt = html.indexOf('id="ssr-preview"');
  assert.ok(rootAt >= 0 && ssrAt > rootAt);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /\\u003cscript\\u003e/);
});

test("isPublicGuestCacheable only for anonymous public notes", () => {
  const note = sampleNote();
  assert.equal(isPublicGuestCacheable(note, false), true);
  assert.equal(isPublicGuestCacheable(note, true), false);
  assert.equal(
    isPublicGuestCacheable(
      sampleNote({
        access: {
          ...note.access,
          effectiveReadScope: "self",
        },
      }),
      false,
    ),
    false,
  );
});

test("injectNotePage writes og-bootstrap when cards exist", () => {
  const html = injectNotePage(
    '<html><head><title>MiyulabMD</title></head><body><div id="root"></div></body></html>',
    sampleNote(),
    "<p>card</p>",
    {
      "https://x.com/norotororo": {
        description: null,
        image: null,
        siteName: "X",
        title: "noro",
        url: "https://x.com/norotororo",
      },
    },
  );
  assert.match(html, /id="og-bootstrap"/);
  assert.match(html, /norotororo/);
});

test("injectNotePage renders discoverable folder crumbs before the article", () => {
  const html = injectNotePage(
    '<html><head><title>MiyulabMD</title></head><body><div id="root"></div></body></html>',
    sampleNote({
      crumbs: [
        { id: "folder-work", name: "work" },
        { id: "folder-docs", name: "docs" },
      ],
    }),
    "<p>body</p>",
    {},
    { showRootCrumb: true },
  );
  assert.match(html, /aria-label="フォルダ"/);
  assert.match(html, /class="ssr-folder-crumbs note-crumb-track"/);
  assert.match(html, /class="document-view-shell note-crumb-shell"/);
  assert.match(html, /href="\/">マイドライブ<\/a>/);
  assert.match(html, /href="\/f\/folder-work">work<\/a>/);
  assert.match(html, /href="\/f\/folder-docs">docs<\/a>/);
  const crumbsAt = html.indexOf("ssr-folder-crumbs");
  const articleAt = html.indexOf("markdown-preview");
  assert.ok(crumbsAt >= 0 && articleAt > crumbsAt);
});

test("injectNotePage omits crumbs when none are visible", () => {
  const html = injectNotePage(
    '<html><head><title>MiyulabMD</title></head><body><div id="root"></div></body></html>',
    sampleNote(),
    "<p>body</p>",
  );
  assert.doesNotMatch(html, /ssr-folder-crumbs/);
});

test("jsonForScript escapes HTML delimiters", () => {
  assert.equal(jsonForScript("<br>"), '"\\u003cbr\\u003e"');
});
