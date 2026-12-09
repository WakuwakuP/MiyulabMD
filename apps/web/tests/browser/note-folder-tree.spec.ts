import { mkdirSync } from "node:fs";
import type { FolderChildrenResult, Note } from "@miyulabmd/shared";
import { expect, type Page, test } from "@playwright/test";
import { note } from "./fixtures/note.ts";

const headers = { "X-MiyulabMD-Session-User": "user:alice" };
const shots = "/tmp/miyulab-note-tree";

const minutes: Note = {
  ...note,
  crumbs: [{ id: "f-meetings", name: "議事録" }],
  folder: "議事録",
  folderId: "f-meetings",
  id: "n-minutes",
  markdown: "# 定例\n\n今日の決定。",
  title: "定例",
};

const specNote: Note = {
  ...minutes,
  id: "n-spec",
  markdown: "# 仕様書\n\n画面の仕様。",
  title: "仕様書",
};

const childNote: Note = {
  ...note,
  crumbs: [
    { id: "f-meetings", name: "議事録" },
    { id: "f-2024", name: "2024" },
  ],
  folder: "議事録/2024",
  folderId: "f-2024",
  id: "n-child",
  markdown: "# 振り返り\n\n子フォルダの本文。",
  title: "振り返り",
};

const sharedNote: Note = {
  ...note,
  crumbs: [{ id: "f-shared", name: "仕様" }],
  folder: "仕様",
  folderId: "f-shared",
  id: "n-shared",
  markdown: "# 共有ドライブのノート\n\nメンバー向けの本文。",
  ownerId: "drive-1",
  ownerKind: "shared_drive",
  title: "共有メモ",
};

const hiddenNote: Note = {
  ...note,
  crumbs: [],
  folder: "秘密の親",
  folderId: null,
  id: "n-hidden",
  markdown: "# 共有されたノート\n\n本文だけ読める。",
  title: "共有されたノート",
};

const notesById: Record<string, Note> = {
  [childNote.id]: childNote,
  [hiddenNote.id]: hiddenNote,
  [minutes.id]: minutes,
  [sharedNote.id]: sharedNote,
  [specNote.id]: specNote,
};

function children(
  folder: FolderChildrenResult["folder"],
  entries: FolderChildrenResult["entries"],
): FolderChildrenResult {
  return { entries, folder, nextCursor: null };
}

const childrenByFolder: Record<string, FolderChildrenResult> = {
  "alice-root": children({ id: "alice-root", name: "マイドライブ", path: [] }, [
    {
      id: "f-meetings",
      name: "議事録",
      parentId: "alice-root",
      type: "folder",
      updatedAt: 1,
    },
    { id: "n-root", title: "直下のノート", type: "note", updatedAt: 1 },
  ]),
  "drive-root": children({ id: "drive-root", name: "チーム", path: [] }, [
    {
      id: "f-shared",
      name: "仕様",
      parentId: "drive-root",
      type: "folder",
      updatedAt: 1,
    },
  ]),
  "f-2024": children({ id: "f-2024", name: "2024", path: ["議事録", "2024"] }, [
    { id: "n-child", title: "振り返り", type: "note", updatedAt: 5 },
  ]),
  "f-meetings": children(
    { id: "f-meetings", name: "議事録", path: ["議事録"] },
    [
      {
        id: "f-2024",
        name: "2024",
        parentId: "f-meetings",
        type: "folder",
        updatedAt: 3,
      },
      { id: "n-minutes", title: "定例", type: "note", updatedAt: 4 },
      { id: "n-spec", title: "仕様書", type: "note", updatedAt: 2 },
    ],
  ),
  "f-shared": children({ id: "f-shared", name: "仕様", path: ["仕様"] }, [
    { id: "n-shared", title: "共有メモ", type: "note", updatedAt: 4 },
    { id: "n-other", title: "別の共有メモ", type: "note", updatedAt: 1 },
  ]),
};

async function mockApp(page: Page) {
  const folderCalls: string[] = [];
  await page.route("**/api/**", (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.startsWith("/api/folders")) {
      folderCalls.push(pathname);
    }
    const noteId = pathname.match(/^\/api\/notes\/([^/]+)$/)?.[1];
    if (noteId && notesById[noteId]) {
      return route.fulfill({ headers, json: notesById[noteId] });
    }
    const folderId = pathname.match(/^\/api\/folders\/([^/]+)\/children$/)?.[1];
    if (folderId && childrenByFolder[folderId]) {
      return route.fulfill({ headers, json: childrenByFolder[folderId] });
    }
    switch (pathname) {
      case "/api/me":
        return route.fulfill({
          json: {
            user: {
              displayName: "Alice",
              email: "alice@example.test",
              id: "alice",
            },
          },
        });
      case "/api/auth/config":
        return route.fulfill({ json: { access: false, mock: true } });
      case "/api/article-sources":
        return route.fulfill({ headers, json: { sources: [] } });
      case "/api/notes":
        return route.fulfill({ headers, json: { notes: [] } });
      case "/api/folders":
        return route.fulfill({
          headers,
          json: { children: [], id: "alice-root", name: "マイドライブ" },
        });
      case "/api/drives/drive-1":
        return route.fulfill({
          headers,
          json: {
            id: "drive-1",
            name: "チーム",
            role: "editor",
            rootFolderId: "drive-root",
          },
        });
      default:
        return route.fulfill({
          headers,
          json: { error: "No fixture" },
          status: 404,
        });
    }
  });
  return { folderCalls };
}

test.beforeAll(() => {
  mkdirSync(shots, { recursive: true });
});

async function capture(page: Page, name: string) {
  await page.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations()
        .filter((animation) => animation instanceof CSSTransition)
        .map((transition) => transition.finished),
    ),
  );
  await page.screenshot({ path: `${shots}/${name}.png` });
}

function folderToggle(page: Page) {
  return page.getByRole("button", { exact: true, name: "フォルダ一覧" });
}

for (const width of [1280, 390]) {
  test(`folder panel motion at ${width}px respects reduced motion`, async ({
    page,
  }) => {
    await mockApp(page);
    await page.setViewportSize({ height: 800, width });
    await page.goto("/n/n-minutes");
    const toggle = folderToggle(page);
    await expect(toggle).toBeVisible();
    const properties = width === 390 ? ["opacity", "translate"] : ["translate"];
    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      await page.emulateMedia({ reducedMotion });
      for (const open of [true, false]) {
        const result = await toggle.evaluate(async (button) => {
          (button as HTMLButtonElement).click();
          await Promise.resolve();
          const transitions = document
            .getAnimations()
            .filter(
              (animation): animation is CSSTransition =>
                animation instanceof CSSTransition &&
                ["translate", "opacity"].includes(animation.transitionProperty),
            );
          const hasPanel = Boolean(document.getElementById("note-folder-tree"));
          const motion = transitions.map((transition) => {
            const effect = transition.effect as KeyframeEffect;
            return {
              duration: effect.getTiming().duration,
              easing: getComputedStyle(effect.target as Element)
                .transitionTimingFunction,
              property: transition.transitionProperty,
            };
          });
          await Promise.all(transitions.map((t) => t.finished));
          return { hasPanel, motion };
        });
        expect(result.hasPanel).toBe(open || reducedMotion !== "reduce");
        expect(result.motion.map((m) => m.property).sort()).toEqual(
          reducedMotion === "reduce" ? [] : properties,
        );
        for (const motion of result.motion) {
          expect(motion.duration).toBe(200);
          expect(motion.easing).toBe("cubic-bezier(0, 0, 0.2, 1)");
        }
        await expect(toggle).toHaveAttribute("aria-expanded", String(open));
      }
    }
  });
}

function stayedPut(
  before: { x: number; y: number; width: number } | null,
  after: { x: number; y: number; width: number } | null,
) {
  expect(Math.abs((after?.x ?? 0) - (before?.x ?? 0))).toBeLessThan(2);
  expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThan(2);
  expect(Math.abs((after?.width ?? 0) - (before?.width ?? 0))).toBeLessThan(2);
}

async function expectNoteColumnHoldsCrumbs(page: Page) {
  const track = await page.locator(".note-crumb-track").boundingBox();
  const article = await page.locator("article").boundingBox();
  const crumbs = await page
    .getByRole("navigation", { name: "フォルダ" })
    .boundingBox();
  expect(Math.abs((track?.width ?? 0) - (article?.width ?? 0))).toBeLessThan(2);
  expect(Math.abs((track?.x ?? 0) - (article?.x ?? 0))).toBeLessThan(2);
  const crumbRight = (crumbs?.x ?? 0) + (crumbs?.width ?? 0);
  const trackRight = (track?.x ?? 0) + (track?.width ?? 0);
  expect(crumbRight).toBeLessThanOrEqual(trackRight + 1);
  expect(crumbs?.x ?? 0).toBeGreaterThanOrEqual((track?.x ?? 0) - 1);
}

test("note page folder tree navigates without leaving the article", async ({
  page,
}) => {
  await mockApp(page);
  await page.setViewportSize({ height: 900, width: 1280 });
  await page.goto("/n/n-minutes");
  await expect(page.getByText("今日の決定。")).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "フォルダ" }),
  ).toHaveCount(0);

  const article = page.locator("article");
  const toggle = folderToggle(page);
  const beforeArticle = await article.boundingBox();
  const beforeToggle = await toggle.boundingBox();
  const crumbBox = await page
    .getByRole("navigation", { name: "フォルダ" })
    .boundingBox();
  await expectNoteColumnHoldsCrumbs(page);
  await capture(page, "desktop-closed");

  await toggle.click();
  const tree = page.getByRole("complementary", { name: "フォルダ" });
  await expect(tree).toBeVisible();
  await expect(
    tree.getByRole("heading", { name: "マイドライブ" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "フォルダ一覧を閉じる" }),
  ).toHaveCount(0);
  await expect(tree.getByRole("link", { name: "直下のノート" })).toBeVisible();
  await expect(
    tree.getByRole("button", { name: "議事録 を折りたたむ" }),
  ).toBeVisible();
  await expect(tree.getByRole("link", { name: "定例" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(tree.getByRole("link", { name: "仕様書" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const openedArticle = await article.boundingBox();
  const openedToggle = await toggle.boundingBox();
  const treeBox = await tree.boundingBox();
  stayedPut(beforeArticle, openedArticle);
  stayedPut(beforeToggle, openedToggle);
  expect(treeBox?.y ?? 0).toBeLessThanOrEqual((crumbBox?.y ?? 0) + 2);
  expect((treeBox?.x ?? 0) + (treeBox?.width ?? 0)).toBeLessThanOrEqual(
    (openedArticle?.x ?? 0) + 2,
  );
  await capture(page, "desktop-tree-open");
  await capture(page, "desktop-wide");

  const url = page.url();
  await tree.getByRole("button", { name: "2024 を展開" }).click();
  await expect(page).toHaveURL(url);
  await expect(tree.getByRole("link", { name: "振り返り" })).toBeVisible();
  await expect(page.getByText("今日の決定。")).toBeVisible();
  await capture(page, "desktop-child-expanded");

  await tree.getByRole("button", { name: "2024 を折りたたむ" }).click();
  await expect(tree.getByRole("link", { name: "振り返り" })).toHaveCount(0);
  await expect(page.getByText("今日の決定。")).toBeVisible();

  await tree.getByRole("link", { name: "仕様書" }).click();
  await expect(page).toHaveURL(/\/n\/n-spec$/);
  await expect(page.getByText("画面の仕様。")).toBeVisible();
  await expect(tree.getByRole("link", { name: "仕様書" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(tree.getByRole("link", { name: "定例" })).not.toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(page.url()).not.toContain("/f/");

  await page.getByText("画面の仕様。").click();
  await expect(tree).toBeVisible();
  await folderToggle(page).click();
  await expect(tree).toHaveCount(0);
  stayedPut(openedArticle, await page.locator("article").boundingBox());
  stayedPut(beforeToggle, await folderToggle(page).boundingBox());
  await expect(page.getByText("画面の仕様。")).toBeVisible();
  await capture(page, "desktop-tree-closed");

  await page.goto("/n/n-minutes?mode=edit");
  await folderToggle(page).click();
  await page
    .getByRole("complementary", { name: "フォルダ" })
    .getByRole("link", { name: "仕様書" })
    .click();
  await expect(page).toHaveURL(/\/n\/n-spec\?mode=edit$/);
});

test("shared drive notes use the same folder listing", async ({ page }) => {
  await mockApp(page);
  await page.goto("/n/n-shared");
  await expect(page.getByText("メンバー向けの本文。")).toBeVisible();
  await page.getByRole("button", { name: "フォルダ一覧" }).click();
  const tree = page.getByRole("complementary", { name: "フォルダ" });
  await expect(tree.getByRole("heading", { name: "チーム" })).toBeVisible();
  await expect(
    tree.getByRole("button", { name: "仕様 を折りたたむ" }),
  ).toBeVisible();
  await expect(
    tree.getByRole("link", { exact: true, name: "共有メモ" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(tree.getByRole("link", { name: "別の共有メモ" })).toBeVisible();
});

for (const { width, height, railWidth } of [
  { height: 844, railWidth: null, width: 390 },
  { height: 800, railWidth: 208, width: 1280 },
  { height: 900, railWidth: 288, width: 1440 },
  { height: 1080, railWidth: 416, width: 1920 },
  { height: 1440, railWidth: 416, width: 2560 },
]) {
  test(`folder list width and truncated names at ${width}px`, async ({
    page,
  }) => {
    await mockApp(page);
    const name =
      "プロジェクト資料と過去のリリースに関する設計レビュー・振り返りのアーカイブ";
    const title =
      "プロジェクトの設計レビューと次回リリースまでに各チームで確認しておきたい事項";
    const listing = childrenByFolder["f-meetings"];
    await page.route("**/api/folders/f-meetings/children", (route) =>
      route.fulfill({
        headers,
        json: {
          ...listing,
          entries: [
            ...listing.entries,
            {
              id: "long-folder",
              name,
              parentId: "f-meetings",
              type: "folder",
              updatedAt: 1,
            },
            { id: "long-note", title, type: "note", updatedAt: 1 },
          ],
        },
      }),
    );
    await page.setViewportSize({ height, width });
    await page.goto("/n/n-minutes");
    const article = page.locator("article");
    await expect(article).toBeVisible();
    const before = await article.boundingBox();
    await folderToggle(page).click();
    const panel = page.getByRole(
      railWidth === null ? "dialog" : "complementary",
      { name: "フォルダ" },
    );
    const labels = [
      panel.getByRole("button", { name: `${name} を展開` }).getByText(name),
      panel.getByRole("link", { name: title }).getByText(title),
    ];
    for (const label of labels) {
      await expect(label).toHaveCSS("text-overflow", "ellipsis");
      await expect(label).toHaveCSS("white-space", "nowrap");
      await expect(label).toHaveCSS("overflow-x", "hidden");
      expect(
        await label.evaluate((node) => node.scrollWidth > node.clientWidth),
      ).toBe(true);
    }
    const scroller = panel.locator("[data-note-tree-scroll]");
    expect(
      await scroller.evaluate((node) => node.scrollWidth - node.clientWidth),
    ).toBe(0);
    await capture(page, `folder-width-capped-${width}`);
    if (railWidth !== null) {
      await expect(panel).toHaveCSS("width", `${railWidth}px`);
      stayedPut(before, await article.boundingBox());
      await expectNoteColumnHoldsCrumbs(page);
    }
  });
}

test("deep folders and unbroken folder names fit on a phone", async ({
  page,
}) => {
  await mockApp(page);
  const crumbs = Array.from({ length: 26 }, (_, i) => ({
    id: `level-${i}`,
    name: i === 0 ? "project".repeat(18) : `第${i}階層`,
  }));
  await page.route("**/api/notes/n-minutes", (route) =>
    route.fulfill({
      headers,
      json: { ...minutes, crumbs, folderId: crumbs.at(-1)?.id },
    }),
  );
  await page.route("**/api/folders/*/children", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2) ?? "";
    const next = crumbs[crumbs.findIndex((crumb) => crumb.id === id) + 1];
    return route.fulfill({
      headers,
      json: children({ id, name: "マイドライブ", path: [] }, [
        next
          ? { ...next, parentId: id, type: "folder", updatedAt: 1 }
          : {
              id: minutes.id,
              title: minutes.title,
              type: "note",
              updatedAt: 1,
            },
      ]),
    });
  });
  await page.setViewportSize({ height: 844, width: 320 });
  await page.goto("/n/n-minutes");
  const crumb = page.getByRole("link", { name: crumbs[0].name });
  await expect(crumb).toBeVisible();
  expect
    .soft(await crumb.evaluate((node) => node.getBoundingClientRect().right))
    .toBeLessThanOrEqual(320);
  await folderToggle(page).click();
  const scroller = page.locator("[data-note-tree-scroll]");
  const current = scroller
    .getByRole("link", { name: "定例" })
    .getByText("定例");
  await expect(current).toBeAttached();
  expect
    .soft(
      await scroller.evaluate((node) => node.scrollWidth - node.clientWidth),
    )
    .toBe(0);
  expect
    .soft(await current.evaluate((node) => node.clientWidth))
    .toBeGreaterThan(24);
});

test("a privately shared note does not reveal its folder or siblings", async ({
  page,
}) => {
  const { folderCalls } = await mockApp(page);
  await page.goto("/n/n-hidden");
  await expect(page.getByText("本文だけ読める。")).toBeVisible();
  await page.getByRole("button", { name: "フォルダ一覧" }).click();
  await expect(
    page.getByText("このノートのフォルダは表示できません。"),
  ).toBeVisible();
  await expect(page.getByText("秘密の親")).toHaveCount(0);
  await expect(page.getByText("兄弟の仕様書")).toHaveCount(0);
  expect(folderCalls.some((path) => path.endsWith("/children"))).toBe(false);
  await expect(page.getByText("本文だけ読める。")).toBeVisible();
});

test("a narrow screen can pick a note and then use the full width", async ({
  page,
}) => {
  await mockApp(page);
  await page.setViewportSize({ height: 844, width: 390 });
  await page.addInitScript(() => {
    localStorage.setItem("miyulabmd:note-folder-tree", "1");
  });
  await page.goto("/n/n-minutes");
  await expect(page.getByText("今日の決定。")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await capture(page, "mobile-closed");

  await page.getByRole("button", { name: "フォルダ一覧" }).click();
  const drawer = page.getByRole("dialog", { name: "フォルダ" });
  await expect(drawer).toBeVisible();
  await expect(
    drawer.getByRole("button", { name: "フォルダ一覧を閉じる" }),
  ).toBeVisible();
  await expect(drawer.getByRole("link", { name: "仕様書" })).toBeVisible();
  await capture(page, "mobile-drawer");

  await drawer.getByRole("link", { name: "仕様書" }).click();
  await expect(page).toHaveURL(/\/n\/n-spec$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("画面の仕様。")).toBeVisible();
  const article = await page.locator("article").boundingBox();
  expect(article?.width ?? 0).toBeGreaterThan(300);

  await page.getByRole("button", { name: "フォルダ一覧" }).click();
  await expect(page.getByRole("link", { name: "仕様書" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("画面の仕様。")).toBeVisible();
  await capture(page, "mobile-after-close");
});

test("a long folder tree scrolls apart from the article", async ({ page }) => {
  await mockApp(page);
  await page.route("**/api/folders/alice-root/children", (route) =>
    route.fulfill({
      headers,
      json: children({ id: "alice-root", name: "マイドライブ", path: [] }, [
        {
          id: "f-meetings",
          name: "議事録",
          parentId: "alice-root",
          type: "folder",
          updatedAt: 200,
        },
        ...Array.from({ length: 36 }, (_, index) => ({
          id: `n-many-${index}`,
          title: `ノート ${String(index + 1).padStart(2, "0")}`,
          type: "note" as const,
          updatedAt: 100 - index,
        })),
      ]),
    }),
  );
  await page.setViewportSize({ height: 800, width: 1280 });
  await page.goto("/n/n-minutes");
  await page.getByRole("button", { exact: true, name: "フォルダ一覧" }).click();
  const tree = page.getByRole("complementary", { name: "フォルダ" });
  const scroller = tree.locator("div.overflow-y-auto");
  await expect(tree.getByRole("link", { name: "ノート 36" })).toBeAttached();
  const before = await scroller.evaluate((node) => ({
    clientHeight: node.clientHeight,
    pageY: window.scrollY,
    scrollHeight: node.scrollHeight,
  }));
  expect(before.scrollHeight).toBeGreaterThan(before.clientHeight);
  await capture(page, "desktop-long-top");
  await scroller.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect
    .poll(() => scroller.evaluate((node) => node.scrollTop))
    .toBeGreaterThan(200);
  expect(await page.evaluate(() => window.scrollY)).toBe(before.pageY);
  await expect(page.getByRole("heading", { name: "定例" })).toBeVisible();
  await capture(page, "desktop-long-scrolled");
});

test("note folder tree in light, dark, and black", async ({ page }) => {
  await mockApp(page);
  await page.setViewportSize({ height: 800, width: 1280 });
  await page.goto("/n/n-minutes");
  for (const theme of ["light", "dark", "black"] as const) {
    await page.evaluate((value) => {
      localStorage.setItem("miyulabmd:theme", value);
      localStorage.setItem("miyulabmd:note-folder-tree", "1");
    }, theme);
    await page.reload();
    const tree = page.getByRole("complementary", { name: "フォルダ" });
    await expect(tree.getByRole("link", { name: "定例" })).toBeVisible();
    await capture(page, `theme-${theme}`);
  }
});

test("only the desktop rail restores its open state across the breakpoint", async ({
  page,
}) => {
  await mockApp(page);
  await page.setViewportSize({ height: 800, width: 1280 });
  await page.goto("/n/n-minutes");
  const toggle = folderToggle(page);
  const rail = page.getByRole("complementary", { name: "フォルダ" });
  const drawer = page.getByRole("dialog", { name: "フォルダ" });
  await toggle.click();
  await expect(rail).toBeVisible();

  await page.setViewportSize({ height: 800, width: 1279 });
  await expect(rail).toHaveCount(0);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(drawer).toBeVisible();
  await page
    .getByRole("button", { name: "背景をクリックしてフォルダ一覧を閉じる" })
    .click({ position: { x: 1000, y: 100 } });
  await expect(drawer).toHaveCount(0);
  await expect(toggle).toBeFocused();

  await toggle.click();
  await drawer.getByRole("button", { name: "フォルダ一覧を閉じる" }).click();
  await expect(drawer).toHaveCount(0);
  await page.setViewportSize({ height: 800, width: 1280 });
  await expect(rail).toBeVisible();
});

test("retrying a root page preserves loaded entries and removes overlaps", async ({
  page,
}) => {
  await mockApp(page);
  let firstAttempts = 0;
  let moreAttempts = 0;
  const first = childrenByFolder["alice-root"];
  await page.route("**/api/folders/alice-root/children*", (route) => {
    const cursor = new URL(route.request().url()).searchParams.get("cursor");
    const attempt = cursor ? ++moreAttempts : ++firstAttempts;
    if (attempt === 1) {
      return route.fulfill({ headers, json: { error: "retry" }, status: 503 });
    }
    const entries = [
      ...first.entries,
      { id: "n-more", title: "次のページ", type: "note", updatedAt: 1 },
    ];
    return route.fulfill({
      headers,
      json: cursor ? { ...first, entries } : { ...first, nextCursor: "next" },
    });
  });
  await page.goto("/n/n-minutes");
  await folderToggle(page).click();
  const rail = page.getByRole("complementary", { name: "フォルダ" });
  await rail.getByRole("button", { name: /もう一度試す/ }).click();
  const more = rail.getByRole("button", { name: "さらに表示" });
  await more.click();
  await expect(more).toBeEnabled();
  const existing = rail.getByRole("link", { name: "直下のノート" });
  await expect(existing).toBeVisible();
  await more.click();
  await expect(rail.getByRole("link", { name: "次のページ" })).toBeVisible();
  await expect(existing).toHaveCount(1);
  await expect(more).toHaveCount(0);
});
