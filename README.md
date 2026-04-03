## terminaldraw

`terminaldraw` is a local-first terminal canvas built on top of `tldraw`.

Each terminal shape is backed by a real PTY session on the user's machine:

- the React app runs on `http://127.0.0.1:5173`
- a local bridge runs on `http://127.0.0.1:4317`
- terminal rendering is handled by `xterm.js`
- shell execution is handled by `node-pty`

The canvas persists locally through `tldraw`'s `persistenceKey`, while shell sessions stay alive inside the bridge so the UI can reconnect after reload.

## Local development

Install dependencies:

```bash
npm install
```

Run both the UI and the localhost bridge:

```bash
npm run dev
```

This generates a short-lived bridge token, starts the PTY bridge, and then starts Vite.

Open `http://127.0.0.1:5173/` in your browser.

## Scripts

```bash
npm run dev         # UI + localhost bridge
npm run dev:ui      # Vite only
npm run dev:bridge  # localhost PTY bridge only
npm run bridge      # one-shot bridge launch
npm run typecheck
npm run build
```

## Notes

- v1 is local-only and single-user.
- The bridge only binds to loopback and rejects requests from unexpected origins.
- Deleting a terminal shape terminates the underlying PTY session.

## License

This project is provided under the MIT license found [here](https://github.com/tldraw/vite-template/blob/main/LICENSE.md). The tldraw SDK is provided under the [tldraw license](https://github.com/tldraw/tldraw/blob/main/LICENSE.md).

## Trademarks

Copyright (c) 2024-present tldraw Inc. The tldraw name and logo are trademarks of tldraw. Please see our [trademark guidelines](https://github.com/tldraw/tldraw/blob/main/TRADEMARKS.md) for info on acceptable usage.

## Distributions

You can find tldraw on npm [here](https://www.npmjs.com/package/@tldraw/tldraw?activeTab=versions).

## Contribution

Please see our [contributing guide](https://github.com/tldraw/tldraw/blob/main/CONTRIBUTING.md). Found a bug? Please [submit an issue](https://github.com/tldraw/tldraw/issues/new).

## Community

Have questions, comments or feedback? [Join our discord](https://discord.tldraw.com/?utm_source=github&utm_medium=readme&utm_campaign=sociallink). For the latest news and release notes, visit [tldraw.dev](https://tldraw.dev).

## Contact

Find us on Twitter/X at [@tldraw](https://twitter.com/tldraw).
