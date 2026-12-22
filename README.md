<div align="center">
  <img src="public/ligate-icon.svg" width="72" alt="">
  <h1>Ligate Canvas</h1>
  <p><strong>A sequence editor and lab notebook that saves to a folder on your computer.</strong><br>
  Work with a plasmid map, sequence, primer library and experiment notes in one window.</p>
  <p>
    <a href="https://github.com/blr33/Ligate-Canvas/releases/latest/download/Ligate-Canvas-macOS.dmg"><img src="docs/images/download-mac.svg" alt="Download Ligate Canvas for Mac, Apple Silicon and Intel" height="46"></a>
    <a href="https://github.com/blr33/Ligate-Canvas/releases/latest/download/Ligate-Canvas-Windows-Setup.exe"><img src="docs/images/download-windows.svg" alt="Download Ligate Canvas for Windows x64" height="46"></a>
  </p>
  <p><a href="#installation">Installation</a> · <a href="docs/guide.md">User guide</a> · <a href="FILE_FORMAT.md">File format</a> · <a href="https://github.com/blr33/Ligate-Canvas/releases">All releases</a> · <a href="LICENSE">MIT license</a></p>
</div>

[![Ligate Canvas in Split view with the built-in project browser, plasmid map, feature list and sequence](docs/images/workspace.png)](docs/images/workspace.png)

## Try it with the example project

1. Launch Canvas and choose **Set up later** to explore without creating files. The example project opens **pUC19** (2,686 bp). In an existing workspace, use **New → DNA / RNA sequence → Open pUC19 example** for a fresh copy.
2. Select **Split**. Click a feature on the map to highlight the corresponding sequence. Click an amino acid to select its codon. Yellow **M** marks methionine anywhere in a translation. An asterisk marks a stop.
3. Open **Annotations** to inspect a feature, or **History** to review previous saves. Use **Export files** for a GenBank or FASTA copy.
4. When you want to keep your work, open **Projects → Set path** and choose a dedicated empty folder. Wait for **Saved** before closing the app.

The [bundled example](src/ui/pUC19.gb) uses [GenBank M77789.2](https://www.ncbi.nlm.nih.gov/nuccore/M77789.2) with seven display annotations. [Addgene #50005](https://www.addgene.org/50005/) lists the corresponding backbone. Canvas uses the public reference and does not claim a sequence match to a specific deposit. See [example provenance](docs/guide.md#example-provenance).

## Keep a reference open

Use **Beside** to keep a notebook, another record or the primer library alongside your work. Drag the divider to resize it. **Swap** brings a reference into the editor. **Lineage** shows sources and records that link back to the active file.

[![Example notebook beside the sequence editor and minimap](docs/images/companion.png)](docs/images/companion.png)

- Press **Space** on a file for Quick Look. Use the explorer dropdown for favorites, recent files, tags and bookmarks.
- In **Tracks**, save a named display preset. In a map view, export SVG or use **Print / PDF**.
- In **History**, choose **Compare** to review a saved version without replacing your work.

## Your files on disk

The built-in **File Explorer** shows projects, folders and records. Open several files in tabs, move them between folders and search by filename, feature or bases. Press **Cmd+K** or **Ctrl+K** for commands. Open **Settings** to change autosave, appearance and shortcut hints.

| In Canvas | In your workspace folder |
| --- | --- |
| Project or folder | An ordinary directory |
| DNA or protein record | A readable JSON file ending in `.ligate` |
| Notebook entry | A `.ligatenote` file with embedded figures and links to records |
| Primer library | A generated `Primers.csv` at the workspace root or in the assigned folder |
| Workspace and history | `Ligate.project.json` indexes records and links. `Ligate versions/` holds saved snapshots. |

Use the download arrow in File Explorer for a ZIP of managed records and available disk history. Unzip it into an empty directory and choose that folder with **Set path**.

**Back up the entire folder** to preserve links, libraries and history. Rename and move records inside Canvas so the index stays current. **Saved locally** means the recovery copy is in app or browser storage. Clearing that storage can erase it.

Canvas shares its [open file format](FILE_FORMAT.md) with [Ligate](https://github.com/blr33/Ligate). To try an existing project, copy its workspace folder and open the copy. Avoid editing the same folder in both apps at once.

## Primer library and notebook

<table>
<tr>
<td width="50%"><a href="docs/images/library.png"><img src="docs/images/library.png" alt="Primer library with sortable columns and the row context menu"></a></td>
<td width="50%"><a href="docs/images/notebook.png"><img src="docs/images/notebook.png" alt="Notebook entry with formatting tools, date and outline"></a></td>
</tr>
<tr>
<td valign="top"><strong>Primer library</strong><br>Choose Global or a project directory. Paste two columns from a spreadsheet or drop a CSV or TSV into Bulk upload. Review the preview before importing.</td>
<td valign="top"><strong>Notebook</strong><br>Use New to create an entry. Paste and resize a figure, insert a table, or link a sequence. Print a selection or the entire note.</td>
</tr>
</table>

- **Customize the library.** Click **+** for a text, number, checkbox or dropdown column. Use **Filters & views** to save a search and column layout. Drag headers or their edges to rearrange or resize them. Click a heading to sort. Right-click a row to copy, duplicate, attach, move or delete it.
- **Exchange data.** Import sequence files including SnapGene `.dna`, GenBank and FASTA. Drop a ZIP into File Explorer to review its folder structure before import. To edit a generated CSV externally, work on a separately named copy and import it back.
- **Share a notebook entry.** Keep the editable original, export Markdown, HTML or Word, or choose PDF in print preview and use the system print dialog.

See the [user guide](docs/guide.md) for map navigation, alignment files, recovery and keyboard shortcuts.

## Installation

Download the installer for your system above. The [latest release](https://github.com/blr33/Ligate-Canvas/releases/latest) includes both installers and [SHA256SUMS.txt](https://github.com/blr33/Ligate-Canvas/releases/latest/download/SHA256SUMS.txt).

| Platform | Install | Verify the downloaded file from its folder |
| --- | --- | --- |
| macOS, Apple Silicon or Intel | Open the disk image and drag **Ligate Canvas** into Applications. | `shasum -a 256 Ligate-Canvas-macOS.dmg` |
| Windows 10 or 11, x64 | Run **Ligate-Canvas-Windows-Setup.exe** and follow the installer. | `Get-FileHash .\Ligate-Canvas-Windows-Setup.exe -Algorithm SHA256` |

Compare the result with the checksum for that filename in the same release. The Mac app is signed ad hoc and has no Apple notarization. The Windows installer is unsigned. Your operating system may display a warning. Check the source and checksum before deciding whether to install.

## Run from source

Install Node.js 22.12 or later and npm. For a desktop build, also install Rust and the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform.

```sh
git clone https://github.com/blr33/Ligate-Canvas.git
cd Ligate-Canvas
npm ci
npm run dev
```

Open [localhost:1426](http://localhost:1426) in a browser. Local folders require a browser that supports directory access. To run the desktop app instead, stop the development server and run `npm run tauri dev`. Use `npm run tauri build` to create a native bundle.

### Contributing

The React editor lives in [src](src/), the desktop shell in [src-tauri](src-tauri/), and the original design studies in [design](design/). Run these checks before opening a pull request.

```sh
npm test
npm run build
npx playwright install chromium
npm run e2e
```

The [desktop workflow](.github/workflows/desktop.yml) builds both platforms on pushes to main. It publishes the installers together and checks the public downloads against the build outputs.

## License

[MIT](LICENSE) · [Third-party notices](NOTICE.md) · [Test fixture credits](src/core/__tests__/fixtures/README.md)

Ligate Canvas is research software and is not intended for clinical use.
