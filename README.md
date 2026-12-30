# Better Annotations for Paseo

A [Paseo](https://paseo.sh) plugin for reviewing an agent's answer, a Markdown file's Preview, or a file's Source, like a doc or a code review. Select any passage, leave a comment, and every waiting comment goes out with your next message, or ask about a chat passage in a new chat. See [OVERVIEW.md](OVERVIEW.md) for what it does and what it stores.

## Install

Enable plugins on the target host under **Settings → Plugins**, then:

```bash
paseo plugin add matheusale/better-annotations
```

To install from Git instead, use `paseo plugin add git:matheusAle/paseo-better-annotations`. Use `--host <url>` to install on another daemon. It installs as `better-annotations`. Remove the original Annotations plugin first: both draw the same toolbar and would add each annotation to a message twice.

## Develop

```bash
npm install
npm run typecheck
paseo plugin install "$PWD"
paseo plugin reload better-annotations
```

`npm run hero` renders `assets/hero.png`, the first listing image, from `assets/hero.html` with Chrome; set `CHROME` to use another Chromium binary.

| Path                     | Runtime | Role                                                                            |
| ------------------------ | ------- | ------------------------------------------------------------------------------- |
| `index.client.tsx`       | App     | Wires the store, the composer pills, and the chat features                      |
| `client/store.ts`        | App     | Client copy of the annotations, chat ones by agent and file ones by workspace   |
| `client/pill.tsx`        | App     | "N annotations" composer pill and its panel, on every platform                  |
| `client/web/`            | App     | Desktop and browser only: selection toolbar, annotation card, badges, send hook; over chats, Markdown Previews, and Source views |
| `client/actions.ts`      | App     | Sending messages and starting a new chat through the Paseo SDK                  |
| `index.server.ts`        | Daemon  | RPC handlers                                                                    |
| `server/store.ts`        | Daemon  | `<PASEO_HOME>/plugin-data/better-annotations/annotations.json`, mode 0600              |
| `shared/annotations.ts`  | Both    | Annotation schema and RPC contracts                                             |

Paseo has no plugin API for chat selections, chat decorations, or the moment a message is sent, so `client/web/` reads the app's DOM. It changes the message box only through the plugin composer API (`client.composers`, Paseo 0.23.0 and later), since the composer is a rich-text editor. Every host selector and internal it relies on is listed at the top of `client/web/dom.ts`; check that file first when a Paseo release breaks the plugin.

- `popover.ts` reads a selection in a chat transcript, a Markdown Preview, or a Source editor, and draws the selection toolbar and the annotation card, styled after Paseo's browser annotation card, in a shadow root on `document.body`.
- `markers.ts` tints annotated passages in chats and file views through the CSS Custom Highlight API and pins numbered badges to waiting ones, styled after Paseo's browser annotation badges.
- `code.ts` reads Source selections and finds code passages again through the CodeMirror view (`codeViewOf` in `dom.ts`), so lines come from the editor and passages outside the rendered lines wait until they scroll in.
- `send-hook.ts` appends waiting annotations, the chat's own and its workspace's file annotations, to the prompt through the composer API on the keys that send or a press of Send, and takes them back out when nothing was sent.

With the plugin on several hosts, each installation only handles chats of agents on its own host (`client/agents.ts`).

## Credits

A fork of [Annotations](https://github.com/neunzig-zehn/paseo-annotations) by neunzig-zehn, under the MIT License, extended with annotations on Markdown file Previews and Source views.

Parts of the selection handling are adapted from [paseo-quote](https://github.com/keefeere/paseo-quote) by Chechulin Serhii, under the MIT License; see [NOTICE.md](NOTICE.md).

## License

MIT
