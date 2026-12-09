import type {
  FolderChildrenResult,
  FolderRecord,
  NoteSummary,
} from "@miyulabmd/shared";
import { useCallback, useEffect, useRef, useState } from "react";

import type { ApiResult } from "./api.ts";
import {
  type ExpansionRequest,
  expansionRefreshLimit,
  type FolderExpansion,
  failFolderExpansion,
  resolveFolderExpansion,
  startFolderExpansion,
} from "./folder-entries.ts";

export type LoadFolderChildren = (
  folderId: string,
  options: { cursor: string | null; limit?: number },
) => Promise<ApiResult<FolderChildrenResult>>;

/**
 * Lazy child listing shared by the drive tree and the note-page tree.
 * A newer request for the same folder wins; collapsing invalidates in-flight
 * responses so a slow page cannot reopen a folder the user closed.
 */
export function useFolderExpansions(
  loadChildren: LoadFolderChildren | undefined,
  notes?: NoteSummary[],
  childrenFolders?: FolderRecord[],
) {
  const [expansions, setExpansions] = useState<
    ReadonlyMap<string, FolderExpansion>
  >(new Map());
  const expansionsRef = useRef(expansions);
  const requestSeqRef = useRef(new Map<string, number>());
  const updateExpansions = useCallback(
    (
      fn: (
        current: ReadonlyMap<string, FolderExpansion>,
      ) => ReadonlyMap<string, FolderExpansion>,
    ) => {
      expansionsRef.current = fn(expansionsRef.current);
      setExpansions(expansionsRef.current);
    },
    [],
  );

  const requestExpansion = useCallback(
    (
      id: string,
      request: ExpansionRequest,
      cursor: string | null,
      limit?: number,
    ) => {
      if (!loadChildren) {
        return;
      }
      const seq = (requestSeqRef.current.get(id) ?? 0) + 1;
      requestSeqRef.current.set(id, seq);
      updateExpansions((current) =>
        new Map(current).set(
          id,
          startFolderExpansion(request, current.get(id)),
        ),
      );
      const settle = (expansion: FolderExpansion) => {
        updateExpansions((current) =>
          current.has(id) && requestSeqRef.current.get(id) === seq
            ? new Map(current).set(id, expansion)
            : current,
        );
      };
      void loadChildren(id, { cursor, limit })
        .then((result) => {
          const previous = expansionsRef.current.get(id);
          settle(
            result.ok
              ? resolveFolderExpansion(result.data, request, previous)
              : failFolderExpansion(result.error, previous),
          );
        })
        .catch(() => {
          settle(
            failFolderExpansion(
              "読み込めませんでした。",
              expansionsRef.current.get(id),
            ),
          );
        });
    },
    [loadChildren, updateExpansions],
  );

  // Reloads replace notes/childrenFolders; revalidate expanded nodes in place
  // so mutations (rename/delete/share) cannot leave phantom rows behind.
  const lastListRef = useRef({ childrenFolders, notes });
  useEffect(() => {
    const previous = lastListRef.current;
    lastListRef.current = { childrenFolders, notes };
    if (
      (previous.notes === notes &&
        previous.childrenFolders === childrenFolders) ||
      !loadChildren
    ) {
      return;
    }
    for (const [id, expansion] of expansionsRef.current) {
      requestExpansion(id, "refresh", null, expansionRefreshLimit(expansion));
    }
  }, [childrenFolders, notes, loadChildren, requestExpansion]);

  const toggle = useCallback(
    (id: string) => {
      if (expansionsRef.current.has(id)) {
        requestSeqRef.current.set(id, (requestSeqRef.current.get(id) ?? 0) + 1);
        updateExpansions((current) => {
          const next = new Map(current);
          next.delete(id);
          return next;
        });
        return;
      }
      requestExpansion(id, "initial", null);
    },
    [requestExpansion, updateExpansions],
  );

  const loadMore = useCallback(
    (id: string) => {
      const expansion = expansionsRef.current.get(id);
      if (!expansion?.nextCursor || expansion.pending) {
        return;
      }
      requestExpansion(id, "more", expansion.nextCursor);
    },
    [requestExpansion],
  );

  const retry = useCallback(
    (id: string) => {
      const expansion = expansionsRef.current.get(id);
      if (!expansion) {
        return;
      }
      requestExpansion(
        id,
        expansion.entries.length === 0 ? "initial" : "refresh",
        null,
        expansionRefreshLimit(expansion),
      );
    },
    [requestExpansion],
  );

  const ensureExpanded = useCallback(
    (id: string) => {
      if (!id || expansionsRef.current.has(id)) {
        return;
      }
      requestExpansion(id, "initial", null);
    },
    [requestExpansion],
  );

  return { ensureExpanded, expansions, loadMore, retry, toggle };
}
