Better Annotations lets you comment on parts of an agent's answer, or of a file, and send those comments with your next message, the way you would review a document.

Select text in a chat, in a Markdown file's Preview, or in a file's Source view and a small toolbar appears:

- **Add to chat** opens an annotation card like the one Paseo shows for browser elements. Write a message about the selection and press Enter (Shift+Enter for a new line), or click outside the card to keep it as is; Escape discards it. The annotation then waits in a "1 annotation" pill above the message box until you send your next message, which carries every waiting annotation in the same block format Paseo uses for annotated browser elements.
- **Ask in new chat** opens the same card for a question and starts a new agent beside the current one, with the same provider, model, mode, and thinking level. The new agent receives the recent conversation as instructions so your question has context, and nothing is sent until you send it. Clicking outside this card only closes it.
- **Copy** copies the selection as Markdown.

While the card is open the selected text stays marked in the chat. Waiting annotations get numbered blue badges on their passages. Click a badge or the tinted text to edit or delete an annotation. The pill opens a panel like Tasks and Subagents that lists the waiting annotations, with Clear all and Send now below them.

## Files

A file has no chat of its own, so an annotation on a file belongs to its workspace, like Paseo's browser annotations: it goes out with the next message from any chat in that workspace and shows in every chat's pill under Files. The message names the file and the lines the passage came from, so the agent can open the file at that spot. In the Source view, use it to review code: the annotation carries the exact selected code and its line numbers, and its marker follows the code when lines above it change. In a Markdown Preview the lines are found by matching the text against the file, and are left out when no match is found. In an editable Source view, clicking annotated code places the cursor; open the annotation from its badge. Ask in new chat is not offered for files. The toolbar appears only in workspaces with at least one chat on this host.

## Where it works

Better Annotations extends the Annotations plugin by neunzig-zehn. Install one or the other, not both: with both installed, each annotation would be added to a message twice. Annotations made with the original plugin are not carried over.

Selecting text, highlights, badges, and adding annotations to your message work in the desktop app and in the browser. On iOS and Android the pill and its panel work, but text selection uses the system menu, which a plugin cannot extend.

Paseo has no plugin API for chat selections or the message box, so the plugin reads the app's page markup. A later Paseo release can break it until the plugin is updated. Requires Paseo 0.11.1 or later; annotating Markdown Previews needs Paseo 0.12 or later, and the Source view was checked against Paseo 0.22.1.

## Data

Annotations, with the quoted text and your comments, are stored on the daemon in `plugin-data/better-annotations/annotations.json` inside the Paseo home directory. They are sent to an agent only as part of a message you send, and from there to that agent's provider like the rest of the message. For file annotations that includes the file path, line numbers, and the selected text or code. "Ask in new chat" also gives the new agent the recent turns of the original chat as instructions. Sent annotations keep their highlight until you delete them.
