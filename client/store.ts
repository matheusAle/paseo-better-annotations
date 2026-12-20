import type { PluginClientContext } from "@getpaseo/plugin/client";
import {
  listAnnotations,
  removeAnnotations,
  saveAnnotations,
  type Annotation,
} from "../shared/annotations";
import { logError } from "./log";

type Rpc = PluginClientContext["rpc"];

const EMPTY: readonly Annotation[] = [];

export type NewAnnotation = Pick<
  Annotation,
  "agentId" | "file" | "quote" | "code" | "anchorText" | "anchor" | "comment"
>;

/**
 * Chat annotations are grouped by their agent, file annotations by their
 * workspace: any chat in the workspace sends them.
 */
function scopeOf(annotation: Pick<Annotation, "agentId" | "file">): string {
  return annotation.file ? `files:${annotation.file.workspaceId}` : `agent:${annotation.agentId}`;
}

/**
 * The client's copy of the daemon's annotations.
 *
 * Changes apply locally first, so the composer pill and the markers follow at
 * once, then persist on the daemon. A failed write reloads from the daemon and
 * rethrows for the caller to report.
 */
export class AnnotationStore {
  private byScope = new Map<string, readonly Annotation[]>();
  private readonly listeners = new Set<() => void>();
  private loading: Promise<void> | null = null;
  /** Bumped on every change, for snapshots derived from several scopes. */
  private revision = 0;

  constructor(private readonly rpc: Rpc) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get version(): number {
    return this.revision;
  }

  /** The chat's own annotations, oldest first. The array is replaced on every change. */
  inChat(agentId: string): readonly Annotation[] {
    return this.byScope.get(`agent:${agentId}`) ?? EMPTY;
  }

  /** Annotations on files of the workspace, oldest first. The array is replaced on every change. */
  inFiles(workspaceId: string): readonly Annotation[] {
    return this.byScope.get(`files:${workspaceId}`) ?? EMPTY;
  }

  /**
   * Annotations waiting to go out with the agent's next message: the chat's
   * own, then those on files of its workspace.
   */
  pending(agentId: string, workspaceId: string | null): Annotation[] {
    const files = workspaceId ? this.inFiles(workspaceId) : EMPTY;
    return [...this.inChat(agentId), ...files].filter((annotation) => annotation.status === "pending");
  }

  /** Reads every annotation from the daemon; concurrent calls share one request. */
  load(): Promise<void> {
    this.loading ??= this.rpc(listAnnotations, {})
      .then(({ annotations }) => {
        const byScope = new Map<string, Annotation[]>();
        for (const annotation of annotations) {
          const scope = scopeOf(annotation);
          const list = byScope.get(scope);
          if (list) list.push(annotation);
          else byScope.set(scope, [annotation]);
        }
        this.byScope = byScope;
        this.notify();
      })
      .catch((error: unknown) => logError("Could not load annotations", error))
      .finally(() => {
        this.loading = null;
      });
    return this.loading;
  }

  async add(input: NewAnnotation): Promise<Annotation> {
    const now = new Date().toISOString();
    const annotation: Annotation = {
      ...input,
      id: randomId(),
      status: "pending",
      createdAt: now,
      updatedAt: now,
    };
    const scope = scopeOf(annotation);
    this.set(scope, [...(this.byScope.get(scope) ?? EMPTY), annotation]);
    await this.persist(() => this.rpc(saveAnnotations, { annotations: [annotation] }));
    return annotation;
  }

  async setComment(annotation: Annotation, comment: string): Promise<void> {
    if (annotation.comment === comment) return;
    await this.replace([annotation.id], (current) => ({ ...current, comment }));
  }

  async markSent(ids: readonly string[]): Promise<void> {
    await this.replace(ids, (current) => ({ ...current, status: "sent" }));
  }

  async remove(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    const drop = new Set(ids);
    const next = new Map(this.byScope);
    let changed = false;
    for (const [scope, annotations] of this.byScope) {
      const kept = annotations.filter((annotation) => !drop.has(annotation.id));
      if (kept.length === annotations.length) continue;
      next.set(scope, kept);
      changed = true;
    }
    if (!changed) return;
    this.commit(next);
    await this.persist(() => this.rpc(removeAnnotations, { ids: [...ids] }));
  }

  private async replace(ids: readonly string[], change: (annotation: Annotation) => Annotation): Promise<void> {
    const targets = new Set(ids);
    const updatedAt = new Date().toISOString();
    const changed: Annotation[] = [];
    const next = new Map(this.byScope);
    for (const [scope, annotations] of this.byScope) {
      if (!annotations.some((annotation) => targets.has(annotation.id))) continue;
      next.set(
        scope,
        annotations.map((annotation) => {
          if (!targets.has(annotation.id)) return annotation;
          const updated = { ...change(annotation), updatedAt };
          changed.push(updated);
          return updated;
        }),
      );
    }
    if (changed.length === 0) return;
    this.commit(next);
    await this.persist(() => this.rpc(saveAnnotations, { annotations: changed }));
  }

  private async persist(write: () => Promise<unknown>): Promise<void> {
    try {
      await write();
    } catch (error) {
      void this.load();
      throw error;
    }
  }

  private set(scope: string, annotations: readonly Annotation[]): void {
    const next = new Map(this.byScope);
    next.set(scope, annotations);
    this.commit(next);
  }

  private commit(next: Map<string, readonly Annotation[]>): void {
    this.byScope = next;
    this.notify();
  }

  private notify(): void {
    this.revision += 1;
    for (const listener of [...this.listeners]) listener();
  }
}

// Annotations are only created from a selection on the web, where `crypto` exists.
declare const crypto: { getRandomValues(array: Uint8Array): Uint8Array };

function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return `ann_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
