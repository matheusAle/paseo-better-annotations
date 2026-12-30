import type { PluginClientContext } from "@getpaseo/plugin/client";
import { Platform } from "react-native";
import type { Annotation } from "../shared/annotations";
import { startNewChat, type SendBehavior } from "./actions";
import { logError } from "./log";
import type { AgentDirectory } from "./agents";
import type { AnnotationStore, NewAnnotation } from "./store";
import { isWebDom, readSendBehavior, web, type DomElement } from "./web/dom";
import { installMarkers, type Markers } from "./web/markers";
import { installPopover, type Passage } from "./web/popover";
import { installSendHook } from "./web/send-hook";
import { installPageStyle } from "./web/theme";

/** How long a newly created agent may take to reach this client's composers. */
const NEW_AGENT_WAIT_MS = 4000;
const NEW_AGENT_POLL_MS = 100;

/** The installed markers, for the composer pill's "show the passage". */
let installedMarkers: Markers | null = null;

/**
 * The page-side features: the selection toolbar over chats and Markdown file
 * views, comment cards, markers, and annotations joining sent messages. Web
 * and desktop only; elsewhere the composer pill is the whole plugin. Returns
 * cleanup.
 */
export function installWebAnnotations(
  client: PluginClientContext,
  store: AnnotationStore,
  agents: AgentDirectory,
): () => void {
  if (Platform.OS !== "web" || !isWebDom()) return () => {};

  /** `askedIn` is the new chat an "Ask in new chat" annotation waits in. */
  const toAnnotation = (passage: Passage, comment: string, askedIn?: string): NewAnnotation => {
    const { target, quote, code, anchorText } = passage;
    const common = { quote, code, anchorText, comment };
    if (target.kind === "file") {
      const { workspaceId, path, lines } = target;
      return { ...common, agentId: null, file: { workspaceId, path, lines }, anchor: null };
    }
    const agentId = askedIn ?? target.agentId;
    return { ...common, agentId, file: null, anchor: agentId === target.agentId ? target.anchor : null };
  };

  const composers: PluginClientContext["composers"] = (selector) => client.composers(selector);
  const removePageStyle = installPageStyle();
  let markers: Markers | null = null;
  const popover = installPopover({
    owns: (target) => (target.kind === "chat" ? agents.has(target.agentId) : agents.hasWorkspace(target.workspaceId)),
    async add(passage, comment) {
      await store.add(toAnnotation(passage, comment));
      // A file view has no message box to return to.
      if (passage.target.kind !== "chat") return;
      // Back to the message box, unless a click outside the card put focus elsewhere.
      const active = web.document.activeElement;
      const fromCard =
        !active || active === web.document.body || active.getAttribute("data-paseo-annotations-field") !== null;
      if (fromCard) focusComposer(composers, passage.target.agentId, 0);
    },
    async ask(passage, comment) {
      // The toolbar offers "Ask in new chat" for chat passages only.
      if (passage.target.kind !== "chat") throw new Error("Ask in new chat works from a chat.");
      const chat = await startNewChat(client.paseo, {
        sourceAgentId: passage.target.agentId,
        anchorText: passage.anchorText,
        comment,
      });
      await store.add(toAnnotation(passage, comment, chat.agentId));
      // Focusing an agent's composer opens its tab.
      focusComposer(composers, chat.agentId, NEW_AGENT_WAIT_MS);
    },
    save: (annotation, comment) => store.setComment(annotation, comment),
    remove: (annotation) => store.remove([annotation.id]),
    closed: (annotation) => markers?.release(annotation.id),
  });
  const installed = installMarkers(store, popover.showAnnotation);
  markers = installed;
  installedMarkers = installed;
  const removeSendHook = installSendHook(composers, store, agents);

  return () => {
    if (installedMarkers === installed) installedMarkers = null;
    removeSendHook();
    installed.dispose();
    popover.dispose();
    removePageStyle();
  };
}

/**
 * Shows an annotated passage in its chat or file view and opens its card
 * there; false when the passage is not on screen or this client has no DOM.
 */
export function editAnnotationInPlace(annotation: Annotation): boolean {
  return installedMarkers?.reveal(annotation, { edit: true }) ?? false;
}

/**
 * Hides the element that contains `node`. The composer pill reserves an icon
 * slot; Tasks and Subagents have none, so on the web the slot is removed.
 */
export function collapseParent(node: unknown): void {
  if (Platform.OS !== "web" || !isWebDom()) return;
  if (!node || typeof node !== "object" || !("parentElement" in node)) return;
  // On React Native Web a view's ref is its DOM element.
  const element = node as DomElement;
  element.parentElement?.style.setProperty("display", "none");
}

/** Settings → Sending → Default send where the app stores it; its default elsewhere. */
export function defaultSendBehavior(): SendBehavior {
  return Platform.OS === "web" && isWebDom() ? readSendBehavior() : "steer";
}

/**
 * Focuses the agent's composer, opening its tab when it is not on screen.
 * A new agent can take a moment to reach this client, so its composer is
 * looked for again for up to `waitMs`; then the plugin gives up quietly.
 */
function focusComposer(composers: PluginClientContext["composers"], agentId: string, waitMs: number): void {
  const deadline = Date.now() + waitMs;
  const attempt = () => {
    const composer = composers({ agentId })[0];
    if (composer) {
      composer.focus().catch((error: unknown) => logError("Could not focus the message box", error));
    } else if (Date.now() < deadline) {
      web.window.setTimeout(attempt, NEW_AGENT_POLL_MS);
    }
  };
  attempt();
}
