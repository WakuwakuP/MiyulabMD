import type {
  FolderChildrenResult,
  FolderEntry,
  Note,
} from "@miyulabmd/shared";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useSearchParams } from "react-router";

import {
  type ApiResult,
  fetchFolder,
  fetchFolderChildren,
  fetchSharedDrive,
} from "../../lib/api.ts";
import { cn } from "../../lib/cn.ts";
import type { FolderExpansion } from "../../lib/folder-entries.ts";
import { prefetchNote } from "../../lib/note-cache.ts";
import {
  folderFocusPath,
  type NoteTreeAnchor,
  nextFocusId,
  noteTreeAnchor,
  noteTreeHref,
  readNoteFolderTreeOpen,
  sortTreeEntries,
  writeNoteFolderTreeOpen,
} from "../../lib/note-folder-sidebar.ts";
import {
  type LoadFolderChildren,
  useFolderExpansions,
} from "../../lib/use-folder-expansions.ts";
import { IconButton } from "../ui/IconButton.tsx";
import {
  ChevronDownIcon,
  CloseIcon,
  FolderIcon,
  MarkdownIcon,
  PanelLeftIcon,
} from "../ui/icons.tsx";

import { FolderBreadcrumbs } from "./FolderBreadcrumbs.tsx";

const NOTE_FOLDER_TREE_ID = "note-folder-tree";

function holdDrawerInert(
  section: Element | null,
  drawer: HTMLElement | null,
  backdrop: HTMLElement | null,
): () => void {
  const spared = new Set<Node>();
  if (drawer) {
    spared.add(drawer);
  }
  if (backdrop) {
    spared.add(backdrop);
  }
  const targets: HTMLElement[] = [];
  const header = document.querySelector("header");
  if (header instanceof HTMLElement) {
    targets.push(header);
  }
  if (section) {
    for (const child of section.children) {
      if (!spared.has(child) && child instanceof HTMLElement) {
        targets.push(child);
      }
    }
  }
  for (const node of targets) {
    node.inert = true;
  }
  return () => {
    for (const node of targets) {
      node.inert = false;
    }
  };
}

const treeRowClass =
  "flex min-h-8 w-full items-center gap-1.5 border-0 py-0.5 pr-2 text-left text-[0.8125rem] leading-5 hover:bg-fill focus-visible:-outline-offset-2";
// 1280px keeps the desktop rail where the tests and the 16px layout expect it.
// 76.25rem keeps a 15rem rail (13rem + 2rem gap) inside the gutter of the
// 46rem column when the root font is larger than 16px.
const RAIL_QUERY = "(min-width: 1280px) and (min-width: 76.25rem)";
type NavigationProps = {
  note: Note;
  showRootCrumb: boolean;
  viewerId: string | null;
};

function folderTreeLayout(rail: boolean) {
  return { open: rail && readNoteFolderTreeOpen(), rail };
}

export function NotePageFolderTree({
  note,
  showRootCrumb,
  viewerId,
}: NavigationProps) {
  const [{ rail, open }, setLayout] = useState(() =>
    folderTreeLayout(
      typeof window !== "undefined" && window.matchMedia(RAIL_QUERY).matches,
    ),
  );
  const buttonRef = useRef<HTMLButtonElement>(null);
  const slideRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLButtonElement>(null);
  const [retainedLayout, setRetainedLayout] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    if (open) {
      setRetainedLayout(rail);
      return;
    }
    if (retainedLayout === null) {
      return;
    }
    // Keep the tree visible through its exit, including a reversed transition.
    const transitions = slideRef.current?.getAnimations() ?? [];
    if (!transitions.length || retainedLayout !== rail) {
      setRetainedLayout(null);
      return;
    }
    let cancelled = false;
    void Promise.allSettled(transitions.map((motion) => motion.finished)).then(
      () => {
        if (!cancelled) {
          setRetainedLayout(null);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open, rail, retainedLayout]);
  useEffect(() => {
    const media = window.matchMedia(RAIL_QUERY);
    const onChange = () => setLayout(folderTreeLayout(media.matches));
    media.addEventListener("change", onChange);
    setLayout((current) =>
      current.rail === media.matches
        ? current
        : folderTreeLayout(media.matches),
    );
    return () => media.removeEventListener("change", onChange);
  }, []);
  const closeDrawer = useCallback(
    () => setLayout({ open: false, rail: false }),
    [],
  );
  useLayoutEffect(() => {
    const section = buttonRef.current?.closest("section");
    if (!(section instanceof HTMLElement)) {
      return;
    }
    section.toggleAttribute("data-note-tree-rail", rail && open);
    return () => section.removeAttribute("data-note-tree-rail");
  }, [open, rail]);
  useLayoutEffect(() => {
    if (rail || !open) {
      return;
    }
    return holdDrawerInert(
      buttonRef.current?.closest("section") ?? null,
      slideRef.current,
      backdropRef.current,
    );
  }, [open, rail]);
  function toggle() {
    if (rail) {
      writeNoteFolderTreeOpen(!open);
    }
    setLayout({ open: !open, rail });
  }
  const slideClass = cn(
    "transition-transform duration-200 ease-out motion-reduce:transition-none",
    !open && "-translate-x-full",
  );
  const panel = (open || retainedLayout === rail) && (
    <FolderPanel
      note={note}
      onClose={rail ? undefined : closeDrawer}
      open={open}
      returnFocusRef={buttonRef}
      viewerId={viewerId}
    />
  );
  return (
    <>
      {rail && (
        <div className="pointer-events-none absolute inset-0 z-10 flex after:flex-1">
          <div
            className={cn("flex min-w-0 flex-1 justify-end", slideClass)}
            inert={!open}
            ref={slideRef}
          >
            <div className="pointer-events-auto sticky top-[var(--header-height)] mr-8 flex h-[calc(var(--app-height,100dvh)-var(--header-height))] w-52 flex-col self-start">
              {panel}
            </div>
          </div>
          <div className="document-column-width" />
        </div>
      )}
      <div className="document-view-shell note-crumb-shell shrink-0">
        <div className="note-crumb-track gap-2">
          <IconButton
            aria-controls={NOTE_FOLDER_TREE_ID}
            aria-expanded={open}
            aria-label="フォルダ一覧"
            className="shrink-0 text-muted aria-expanded:text-accent"
            onClick={toggle}
            ref={buttonRef}
            title="フォルダ一覧"
            variant="ghost"
          >
            <PanelLeftIcon />
          </IconButton>
          <FolderBreadcrumbs
            className="mb-0! min-w-0 flex-1"
            crumbs={note.crumbs ?? []}
            readonly={true}
            showRootCrumb={showRootCrumb}
          />
        </div>
      </div>
      {!rail && (
        <>
          <button
            aria-hidden={!open}
            aria-label="背景をクリックしてフォルダ一覧を閉じる"
            className={cn(
              "fixed inset-x-0 bottom-0 top-[var(--header-height)] z-50 cursor-default border-0 bg-overlay/35 transition-opacity duration-200 ease-out motion-reduce:transition-none",
              !open && "pointer-events-none opacity-0",
            )}
            inert={!open}
            onClick={closeDrawer}
            ref={backdropRef}
            type="button"
          />
          <div
            className={cn(
              "fixed bottom-0 left-0 top-[var(--header-height)] z-50 flex w-[min(20rem,80dvw,calc(100dvw-1.5rem))] flex-col border-r border-border bg-canvas",
              (open || retainedLayout === rail) && "shadow-menu",
              slideClass,
            )}
            inert={!open}
            ref={slideRef}
          >
            {panel}
          </div>
        </>
      )}
    </>
  );
}

function FolderPanel({
  note,
  onClose,
  open,
  returnFocusRef,
  viewerId,
}: {
  note: Note;
  onClose?: () => void;
  open: boolean;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
  viewerId: string | null;
}) {
  const drawer = Boolean(onClose);
  const closeRef = useRef<HTMLButtonElement>(null);
  const { crumbs, folderId, ownerId, ownerKind } = note;
  const anchor = useMemo(
    () =>
      noteTreeAnchor(
        { crumbs: crumbs ?? [], folderId, ownerId, ownerKind },
        viewerId,
      ),
    [crumbs, folderId, ownerId, ownerKind, viewerId],
  );
  useEffect(() => {
    if (!(open && onClose)) {
      return;
    }
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      returnFocusRef.current?.focus({ preventScroll: true });
    };
  }, [onClose, open, returnFocusRef]);

  const closeButton = onClose && (
    <IconButton
      aria-label="フォルダ一覧を閉じる"
      className="shrink-0 text-muted hover:text-ink"
      onClick={onClose}
      ref={closeRef}
    >
      <CloseIcon />
    </IconButton>
  );
  return (
    <aside
      aria-label="フォルダ"
      aria-modal={drawer ? true : undefined}
      className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-canvas"
      id={NOTE_FOLDER_TREE_ID}
      role={drawer ? "dialog" : undefined}
      tabIndex={drawer ? -1 : undefined}
    >
      {anchor.status === "hidden" ? (
        <div className="flex items-start gap-2 px-3 pt-3">
          <p className="m-0 min-w-0 flex-1 pt-1 text-sm text-muted">
            このノートのフォルダは表示できません。
          </p>
          {closeButton}
        </div>
      ) : (
        <VisibleFolder
          anchor={anchor}
          closeButton={closeButton}
          key={JSON.stringify([viewerId, ownerId, folderId, anchor])}
          note={note}
          onClose={onClose}
          viewerId={viewerId}
        />
      )}
    </aside>
  );
}

type VisibleAnchor = Exclude<NoteTreeAnchor, { status: "hidden" }>;

function VisibleFolder({
  anchor,
  closeButton,
  note,
  onClose,
  viewerId,
}: {
  anchor: VisibleAnchor;
  closeButton: ReactNode;
  note: Note;
  onClose?: () => void;
  viewerId: string | null;
}) {
  const root = useDriveRoot(anchor, viewerId);
  const heading =
    root.state.phase === "ready" ? folderHeading(root.state.page.folder) : null;
  return (
    <>
      <div className="shrink-0 pt-3">
        {heading?.parents && (
          <p
            className="m-0 truncate px-3 text-xs text-muted"
            title={heading.parents}
          >
            {heading.parents}
          </p>
        )}
        <div className="flex h-8 items-center gap-1 pr-2 pl-3">
          <h2
            className="m-0 min-w-0 flex-1 truncate text-sm font-semibold leading-none"
            title={heading?.name}
          >
            {heading?.name}
          </h2>
          {closeButton}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto" data-note-tree-scroll="">
        <FolderListing
          note={note}
          onClose={onClose}
          root={root}
          viewerId={viewerId}
        />
      </div>
    </>
  );
}

function folderHeading(folder: FolderChildrenResult["folder"]): {
  name: string;
  parents: string | null;
} {
  const visible = folder.path.filter((part) => part.length > 0);
  const name = visible.at(-1) || folder.name;
  const parents = visible.slice(0, -1);
  return {
    name,
    parents: parents.length > 0 ? parents.join(" / ") : null,
  };
}

type RootFolder = ReturnType<typeof useDriveRoot>;

function FolderListing({
  note,
  onClose,
  root: { state: root, reload, loadMore, pendingMore },
  viewerId,
}: {
  note: Note;
  onClose?: () => void;
  root: RootFolder;
  viewerId: string | null;
}) {
  if (root.phase === "loading") {
    return <p className="px-5 py-3 text-sm text-muted">読み込み中…</p>;
  }
  if (root.phase === "hidden") {
    return (
      <p className="px-5 py-3 text-sm text-muted">
        このノートのフォルダは表示できません。
      </p>
    );
  }
  if (root.phase === "error") {
    return (
      <button
        className="cursor-pointer border-0 bg-transparent px-5 py-3 text-left text-sm text-muted"
        onClick={reload}
        type="button"
      >
        読み込めませんでした。（もう一度試す）
      </button>
    );
  }
  if (root.page.entries.length === 0) {
    return (
      <p className="px-5 py-3 text-sm text-muted">このフォルダは空です。</p>
    );
  }
  return (
    <SidebarEntries
      note={note}
      onClose={onClose}
      onLoadMore={loadMore}
      page={root.page}
      pendingMore={pendingMore}
      rootId={root.page.rootId}
      viewerId={viewerId}
    />
  );
}

type RootPage = FolderChildrenResult & { rootId: string };

type RootState =
  | { phase: "loading" }
  | { phase: "hidden" }
  | { phase: "error" }
  | { phase: "ready"; page: RootPage };

async function resolveDriveRootId(
  anchor: VisibleAnchor,
  viewerId: string | null,
): Promise<ApiResult<string>> {
  if (anchor.status === "visible-top") {
    return { data: anchor.folderId, ok: true };
  }
  if (anchor.status === "shared-drive") {
    const drive = await fetchSharedDrive(anchor.driveId, { viewerId });
    return drive.ok ? { data: drive.data.rootFolderId, ok: true } : drive;
  }
  const root = await fetchFolder(undefined, { viewerId });
  if (!root.ok) {
    return root;
  }
  return root.data.id
    ? { data: root.data.id, ok: true }
    : { error: "フォルダが見つかりません。", ok: false, status: 404 };
}

type RootRequest =
  | { kind: "initial" }
  | { kind: "more"; id: string; cursor: string; entries: FolderEntry[] };

async function loadRootPage(
  anchor: VisibleAnchor,
  request: RootRequest,
  signal: AbortSignal,
  viewerId: string | null,
): Promise<ApiResult<RootPage>> {
  const root =
    request.kind === "initial"
      ? await resolveDriveRootId(anchor, viewerId)
      : { data: request.id, ok: true as const };
  if (!root.ok) {
    return root;
  }
  signal.throwIfAborted();
  const page = await fetchFolderChildren(root.data, {
    cursor: request.kind === "more" ? request.cursor : undefined,
    signal,
    viewerId,
  });
  if (!page.ok) {
    return page;
  }
  const entries =
    request.kind === "more"
      ? mergeEntries(request.entries, page.data.entries)
      : page.data.entries;
  return { data: { ...page.data, entries, rootId: root.data }, ok: true };
}

function useDriveRoot(anchor: VisibleAnchor, viewerId: string | null) {
  const [state, setState] = useState<RootState>({ phase: "loading" });
  const [request, setRequest] = useState<RootRequest | null>({
    kind: "initial",
  });

  useEffect(() => {
    if (!request) {
      return;
    }
    const controller = new AbortController();
    function finish(result: ApiResult<RootPage>) {
      if (controller.signal.aborted) {
        return;
      }
      setRequest(null);
      if (result.ok) {
        setState({ page: result.data, phase: "ready" });
      } else if (request?.kind === "initial") {
        setState({
          phase:
            result.status === 403 || result.status === 404 ? "hidden" : "error",
        });
      }
    }
    void loadRootPage(anchor, request, controller.signal, viewerId).then(
      finish,
      () => finish({ error: "読み込めませんでした。", ok: false, status: 0 }),
    );
    return () => controller.abort();
  }, [anchor, request, viewerId]);

  function reload() {
    setState({ phase: "loading" });
    setRequest({ kind: "initial" });
  }

  function loadMore() {
    if (state.phase === "ready" && state.page.nextCursor && !request) {
      setRequest({
        cursor: state.page.nextCursor,
        entries: state.page.entries,
        id: state.page.rootId,
        kind: "more",
      });
    }
  }
  return { loadMore, pendingMore: request?.kind === "more", reload, state };
}

function mergeEntries(
  current: readonly FolderEntry[],
  page: readonly FolderEntry[],
): FolderEntry[] {
  const seen = new Set(current.map((entry) => `${entry.type}:${entry.id}`));
  return [
    ...current,
    ...page.filter((entry) => !seen.has(`${entry.type}:${entry.id}`)),
  ];
}

const MAX_FOCUS_PAGES = 8;

function takeCursor(seen: Set<string>, key: string, cursor: string): boolean {
  const prefix = `${key}:`;
  const token = `${prefix}${cursor}`;
  if (seen.has(token)) {
    return false;
  }
  let count = 0;
  for (const item of seen) {
    if (item.startsWith(prefix)) {
      count += 1;
    }
  }
  if (count >= MAX_FOCUS_PAGES) {
    return false;
  }
  seen.add(token);
  return true;
}

function followUntilVisible({
  crumbs,
  expansions,
  folderId,
  followed,
  loadMore,
  noteId,
  onLoadMore,
  page,
  pendingMore,
  rootId,
}: {
  crumbs: readonly { id: string }[];
  expansions: ReadonlyMap<string, FolderExpansion>;
  folderId: string | null;
  followed: Set<string>;
  loadMore: (id: string) => void;
  noteId: string;
  onLoadMore: () => void;
  page: FolderChildrenResult;
  pendingMore: boolean;
  rootId: string;
}) {
  const rootTarget = nextFocusId(rootId, rootId, crumbs, folderId, noteId);
  if (
    rootTarget &&
    page.nextCursor &&
    !pendingMore &&
    !page.entries.some((entry) => entry.id === rootTarget) &&
    takeCursor(followed, "root", page.nextCursor)
  ) {
    onLoadMore();
  }
  for (const id of folderFocusPath(rootId, crumbs, folderId)) {
    const expansion = expansions.get(id);
    if (
      !expansion ||
      expansion.pending ||
      expansion.error ||
      !expansion.nextCursor
    ) {
      continue;
    }
    const target = nextFocusId(id, rootId, crumbs, folderId, noteId);
    if (!target || expansion.entries.some((entry) => entry.id === target)) {
      continue;
    }
    if (takeCursor(followed, id, expansion.nextCursor)) {
      loadMore(id);
    }
  }
}

function SidebarEntries({
  note,
  page,
  rootId,
  onClose,
  onLoadMore,
  pendingMore,
  viewerId,
}: {
  note: Note;
  page: FolderChildrenResult;
  rootId: string;
  onClose?: () => void;
  onLoadMore: () => void;
  pendingMore: boolean;
  viewerId: string | null;
}) {
  const loadChildren = useCallback<LoadFolderChildren>(
    (id, { cursor, limit }) =>
      fetchFolderChildren(id, {
        cursor: cursor ?? undefined,
        limit,
        viewerId,
      }),
    [viewerId],
  );
  const folders = useFolderExpansions(loadChildren);
  const { ensureExpanded, expansions, loadMore } = folders;
  const followed = useRef({ key: "", seen: new Set<string>() });
  const focusKey = `${note.id}:${rootId}`;
  if (followed.current.key !== focusKey) {
    followed.current = { key: focusKey, seen: new Set() };
  }
  const crumbs = note.crumbs ?? [];
  useEffect(() => {
    for (const id of folderFocusPath(rootId, crumbs, note.folderId)) {
      ensureExpanded(id);
    }
  }, [crumbs, ensureExpanded, note.folderId, rootId]);
  useEffect(() => {
    followUntilVisible({
      crumbs,
      expansions,
      folderId: note.folderId,
      followed: followed.current.seen,
      loadMore,
      noteId: note.id,
      onLoadMore,
      page,
      pendingMore,
      rootId,
    });
  }, [
    crumbs,
    expansions,
    loadMore,
    note.folderId,
    note.id,
    onLoadMore,
    page,
    pendingMore,
    rootId,
  ]);
  return (
    <ul className="m-0 list-none p-0">
      <TreeEntries
        depth={0}
        entries={page.entries}
        tree={{
          currentNoteId: note.id,
          folders,
          onClose,
          rowClass: cn(treeRowClass, !onClose && "mx-1 rounded-full"),
        }}
      />
      {page.nextCursor && (
        <li>
          <button
            className="cursor-pointer border-0 bg-transparent px-5 py-1.5 text-sm text-accent"
            disabled={pendingMore}
            onClick={onLoadMore}
            type="button"
          >
            {pendingMore ? "読み込み中…" : "さらに表示"}
          </button>
        </li>
      )}
    </ul>
  );
}

function treeIndent(depth: number) {
  return { paddingLeft: `${0.75 + depth * 0.7}rem` };
}

type SidebarTree = {
  rowClass: string;
  currentNoteId: string;
  folders: ReturnType<typeof useFolderExpansions>;
  onClose?: () => void;
};

function scrollToCurrentNote(node: HTMLAnchorElement | null) {
  const scroller = node?.closest("[data-note-tree-scroll]");
  if (!(node && scroller instanceof HTMLElement)) {
    return;
  }
  const row = node.getBoundingClientRect();
  const box = scroller.getBoundingClientRect();
  if (row.top < box.top) {
    scroller.scrollTop -= box.top - row.top;
  } else if (row.bottom > box.bottom) {
    scroller.scrollTop += row.bottom - box.bottom;
  }
}

function TreeEntries({
  tree,
  depth,
  entries,
}: {
  tree: SidebarTree;
  depth: number;
  entries: FolderEntry[];
}) {
  const { currentNoteId, onClose } = tree;
  const [searchParams] = useSearchParams();
  const mode = searchParams.get("mode");
  return sortTreeEntries(entries).map((entry) =>
    entry.type === "folder" ? (
      <FolderBranch
        depth={depth}
        entry={entry}
        key={`folder:${entry.id}`}
        tree={tree}
      />
    ) : (
      <li key={`note:${entry.id}`}>
        <Link
          aria-current={entry.id === currentNoteId ? "page" : undefined}
          className={cn(
            tree.rowClass,
            "text-inherit no-underline aria-[current=page]:bg-fill",
            "aria-[current=page]:font-semibold aria-[current=page]:text-accent",
          )}
          onClick={onClose}
          onPointerEnter={() => prefetchNote(entry.id)}
          ref={entry.id === currentNoteId ? scrollToCurrentNote : undefined}
          style={treeIndent(depth)}
          to={noteTreeHref(entry.id, mode)}
        >
          <span aria-hidden={true} className="w-3.5 shrink-0" />
          <span className="grid size-4 shrink-0 place-items-center [&_svg]:size-4">
            <MarkdownIcon />
          </span>
          <span className="min-w-0 flex-1 truncate">{entry.title}</span>
        </Link>
      </li>
    ),
  );
}

function FolderBranch({
  tree,
  depth,
  entry,
}: {
  tree: SidebarTree;
  depth: number;
  entry: Extract<FolderEntry, { type: "folder" }>;
}) {
  const expansion = tree.folders.expansions.get(entry.id);
  const expanded = expansion !== undefined;
  return (
    <li>
      <button
        aria-expanded={expanded}
        aria-label={
          expanded ? `${entry.name} を折りたたむ` : `${entry.name} を展開`
        }
        className={cn(
          tree.rowClass,
          "cursor-pointer bg-transparent text-inherit",
        )}
        onClick={() => tree.folders.toggle(entry.id)}
        style={treeIndent(depth)}
        type="button"
      >
        <ChevronDownIcon
          className={cn(
            "size-3.5 shrink-0 text-muted transition-transform",
            !expanded && "-rotate-90",
          )}
        />
        <span className="grid size-4 shrink-0 place-items-center [&_svg]:size-4">
          <FolderIcon />
        </span>
        <span className="min-w-0 flex-1 truncate">{entry.name}</span>
      </button>
      {expansion && (
        <ul className="m-0 list-none p-0">
          <ExpansionBody
            depth={depth + 1}
            expansion={expansion}
            folderId={entry.id}
            tree={tree}
          />
        </ul>
      )}
    </li>
  );
}

function ExpansionBody({
  tree,
  depth,
  expansion,
  folderId,
}: {
  tree: SidebarTree;
  depth: number;
  expansion: FolderExpansion;
  folderId: string;
}) {
  const { loadMore, retry } = tree.folders;
  const pad = treeIndent(depth);
  const status = expansionStatus(expansion, folderId, pad, loadMore, retry);
  return (
    <>
      {expansion.entries.length > 0 && (
        <TreeEntries depth={depth} entries={expansion.entries} tree={tree} />
      )}
      {status}
    </>
  );
}

function expansionStatus(
  expansion: FolderExpansion,
  folderId: string,
  pad: { paddingLeft: string },
  loadMore: (id: string) => void,
  retry: (id: string) => void,
) {
  if (expansion.error) {
    return (
      <li>
        <button
          className="cursor-pointer border-0 bg-transparent py-1.5 text-left text-sm text-muted"
          onClick={() => retry(folderId)}
          style={pad}
          type="button"
        >
          読み込めませんでした。（もう一度試す）
        </button>
      </li>
    );
  }
  if (expansion.pending) {
    return (
      <li className="py-1.5 text-sm text-muted" style={pad}>
        読み込み中…
      </li>
    );
  }
  if (expansion.entries.length === 0) {
    return (
      <li className="py-1.5 text-sm text-muted" style={pad}>
        このフォルダは空です。
      </li>
    );
  }
  if (!expansion.nextCursor) {
    return null;
  }
  return (
    <li>
      <button
        className="cursor-pointer border-0 bg-transparent py-1.5 text-left text-sm text-accent"
        onClick={() => loadMore(folderId)}
        style={pad}
        type="button"
      >
        さらに表示
      </button>
    </li>
  );
}
