/*
 * Pending annotations join the next message sent from the agent's composer:
 * the chat's own, and those on files of the agent's workspace.
 *
 * Paseo has no hook that changes a message before it is sent, so this listens
 * in the capture phase, ahead of the composer: on the keys that send, or a
 * press of Send, the annotations are appended to the prompt through the
 * plugin composer API. The composer then reads its live text and sends it.
 * One task later the outcome is visible: an emptied prompt means the message
 * went out; the block still in place means nothing was sent (an empty
 * composer, a busy one) and it is taken back out.
 */

import type { PluginClientContext } from "@getpaseo/plugin/client";
import type { Annotation } from "../../shared/annotations";
import type { AgentDirectory } from "../agents";
import { formatAnnotations, paragraphAfter } from "../format";
import { logError } from "../log";
import type { AnnotationStore } from "../store";
import {
  COMPOSER_ROOT,
  agentIdAround,
  elementOf,
  isSendButton,
  readSendShortcut,
  web,
  type DomKeyboardEvent,
  type DomListener,
} from "./dom";

type Composers = PluginClientContext["composers"];

export function installSendHook(
  composers: Composers,
  store: AnnotationStore,
  agents: AgentDirectory,
): () => void {
  const composerOf = (agentId: string) => composers({ agentId })[0] ?? null;

  const attach = (agentId: string) => {
    const composer = composerOf(agentId);
    if (!composer) return;
    const prompt = composer.prompt;
    // Slash commands run in the app and never reach the agent.
    if (prompt.trimStart().startsWith("/")) return;
    const annotations = store.pending(agentId, agents.workspaceOf(agentId));
    if (annotations.length === 0) return;
    const block = paragraphAfter(prompt, formatAnnotations(annotations));
    try {
      composer.setPrompt(prompt + block);
    } catch (error) {
      logError("Could not add annotations to the message", error);
      return;
    }
    web.window.setTimeout(() => settle(agentId, annotations, block), 0);
  };

  const settle = (agentId: string, annotations: Annotation[], block: string) => {
    const composer = composerOf(agentId);
    const prompt = composer?.prompt ?? "";
    const at = prompt.lastIndexOf(block);
    if (composer && at >= 0) {
      composer.setPrompt(prompt.slice(0, at) + prompt.slice(at + block.length));
      return;
    }
    const ids = annotations.map((annotation) => annotation.id);
    store.markSent(ids).catch((error: unknown) => logError("Could not mark annotations sent", error));
  };

  /** Enter sends, or Cmd/Ctrl+Enter under Settings → Sending → Send with Cmd/Ctrl+Enter. */
  const onKeyDown: DomListener = (raw) => {
    const event = raw as DomKeyboardEvent;
    if (event.key !== "Enter" || event.shiftKey || event.altKey || event.isComposing) return;
    if (readSendShortcut() === "mod-enter" && !event.metaKey && !event.ctrlKey) return;
    const target = elementOf(event.target);
    if (!target?.closest(COMPOSER_ROOT)) return;
    const agentId = agentIdAround(target);
    if (agentId && agents.has(agentId)) attach(agentId);
  };

  const onClick: DomListener = (event) => {
    const target = elementOf(event.target);
    if (!target?.closest(COMPOSER_ROOT) || !isSendButton(target)) return;
    const agentId = agentIdAround(target);
    if (agentId && agents.has(agentId)) attach(agentId);
  };

  web.document.addEventListener("keydown", onKeyDown, true);
  web.document.addEventListener("click", onClick, true);
  return () => {
    web.document.removeEventListener("keydown", onKeyDown, true);
    web.document.removeEventListener("click", onClick, true);
  };
}
