# Ligate Canvas

A local-first sequence editor and electronic lab notebook for the desktop and browser. Browse projects in a collapsible file tree, open records in tabs, and use **Split** to work with a map and sequence together.

![Ligate Canvas showing a linked plasmid map, feature list and sequence editor](docs/images/workspace.png)

## Explore a workspace

- **Projects** opens the file explorer. Choose **Set path** to use a local directory, or start with the example in browser storage.
- **Search** narrows results by file, feature or bases. **Commands** opens the command palette with Ctrl+K or Cmd+K.
- **Split** links the map, feature list and sequence selection. Choose an inspector above the canvas for annotations, history, alignments or exports.
- **Primer library** opens a spreadsheet with global and project directories, bulk paste and CSV export.
- **New → Notebook entry** creates a dated document with rich text, tables, resizable images, links, a navigable outline and print options.

## Run from source

Use Node.js 22.12 or later and npm. From the repository root run

```sh
npm ci
npm run dev
```

Open [localhost:1426](http://localhost:1426). Use a browser with directory access to connect a local folder. For the native app, install the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your operating system and run `npm run tauri dev`. Run `npm run tauri build` for a local desktop bundle.

## Storage and compatibility

The workspace uses the same [record formats](FILE_FORMAT.md) as [Ligate](https://github.com/blr33/Ligate). Canvas uses a separate desktop identifier and development port. Connect a copy of an existing workspace to try it. Avoid editing the same folder in two apps at once. Browser recovery is specific to that browser profile and origin.

See the [user guide](docs/guide.md) for ZIP imports, version history, keyboard shortcuts and notebook exports.

## Checks

```sh
npm test
npm run build
npx playwright install chromium
npm run e2e
```

The [original design studies](design/) are kept separately from the working app in `src/`. The desktop shell is in `src-tauri/`.

## License

[MIT](LICENSE). See [third-party notices](NOTICE.md) and [test fixture credits](src/core/__tests__/fixtures/README.md).
