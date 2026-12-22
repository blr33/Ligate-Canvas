# Ligate Canvas user guide

[Overview and downloads](../README.md) · [File format](../FILE_FORMAT.md)

## Project storage

Choose **File Explorer → Set path** and select a dedicated empty directory. Browsers display the directory name. The desktop picker can show its full path. **Create new → Project** creates a named top-level folder with a briefcase icon. Right-click a project to add subfolders or choose where new files go. Right-click a file to rename, duplicate, move, copy, download or open version history. See the [portable file format](../FILE_FORMAT.md) for examples and compatibility rules.

Ligate creates real subfolders, one editable `.ligate` file per sequence or protein, one `.ligatenote` per notebook entry, and a `Ligate.project.json` index containing the project structure, primer repository and alignments. Select the same folder to reopen it later. Browser folder access requires desktop Chrome or Edge and user permission. The desktop app uses a native picker.

By default, Ligate schedules an autosave 0.5 seconds after a change. Wait for **Saved** before quitting. **Saved locally** means a recovery copy exists only in this browser profile, subject to its storage limits. It is restored when you open the same app again. Local recovery can contain sensitive data. Choose a project folder for durable storage.

Use the sidebar to rename folders and drag records between them. Rename and move files through Ligate so the index stays consistent. If a file has changed externally, save your workspace to a fresh empty directory to preserve both versions. Closing a tab leaves its record in the sidebar. Right-click a tab for **Duplicate** or **Copy to…**.

## Working with related files

- Select a file in the explorer and press **Space** for Quick Look. Single-click a closed record to preview it in a temporary tab. Double-click to keep it open. Right-click to favorite it, tag it, copy its saved path or reveal it on desktop.
- Shift-click a range or use Cmd-click or Ctrl-click to select individual files. Tag the group, open tabs or drag the group into another folder. Hold Option or Alt when dropping to make copies. The **All files** dropdown filters by favorites, recent files, tags, missing sources and bookmarked records. **This week** covers notebook edits in the past seven days.
- Use **Beside** or drag a tab into the document area. Drop near the bottom for a stacked layout. Drag the divider or focus it and press arrow keys. Record previews are read-only summaries. **Swap** switches which document is editable. The library in this pane is editable.
- **Lineage** shows sources up to six levels deep and direct references. Follow a record to inspect its own connections. **History → Compare** summarizes changed fields, including length and the first differing sequence position. Open a separate copy for a complete inspection.
- The star near sequence zoom bookmarks a position. Click the diamond on the minimap to return. Bookmarks are fixed coordinates and do not follow inserted or removed bases. Use **Tracks** to adjust line spacing or put features above translations. **Settings** offers a compact layout.
- For an open map, choose a style in **Tracks**. **Save SVG** exports the rendered diagram. **Print / PDF** opens the system print dialog. Check label spacing at the desired zoom before exporting.

### Storage and recovery

The download arrow in File Explorer creates a ZIP of the current managed records, generated CSV files and project index. Folder-backed workspaces include saved disk versions. Browser-only exports capture current records without older browser snapshots. To reopen, extract the ZIP into an empty directory and select it with **Set path**. The import drop zone is for importing external records.

Personal views, tags, favorites, bookmarks, column types and templates stay on this device. The archive excludes unrelated files and Git metadata. Large archives require enough free memory for the workspace and its history. The branch indicator reads a local branch from a standard Git checkout. Canvas does not commit, merge or sync changes. If a tracked file changes outside the app, save a separate snapshot of unsaved work before reopening the folder.

## Notebook files and printing

Type `[[` to search for a record and add a link. The reference uses the record ID. Inserted text is a snapshot of its name. Type `/` at the start of a line for the Insert menu. **Note actions** exports Markdown or saves one reusable template containing text, dates and tables on this device. Use **Insert → Insert template** in another note. Markdown is a sharing format. Keep the editable note for full formatting and links.

### Paste and resize a figure

Click in the entry body and paste a screenshot or copied image with **Cmd+V** or **Ctrl+V**. Ligate embeds PNG, JPEG, GIF and WebP images as figure blocks. To browse for a file, use **Insert → Add image**. Edit the caption below the figure.

Hover over the image and drag the lower-right corner. You can also tab to the resize handle and use the arrow keys. Hold Shift for larger steps. Resizing keeps the original bytes and aspect ratio. The display width travels with the note and is used in print, HTML and Word output, subject to page limits.

### Save and print

Choose **Save note** (Ctrl/Cmd+S) to download an editable `.ligatenote` file. Use File → Open to restore it. Use **Insert** for text, tables, images, dates and sequence links. Images are embedded. Links refer to open record IDs and do not include the sequence files.

**Print note** opens a preview with title, date and time, page numbers, table coordinates, images and linked record options. **Print selection** uses highlighted text within one block or the checked blocks in document order. Highlighted text takes priority. In the preview, choose **Save as** for HTML, Word (.docx), or PDF. PDF opens the computer’s print dialog. Choose **Save as PDF** there. **Print** opens the same dialog to choose a printer. Pagination depends on the print engine.

Hover over a toolbar icon for 0.3 seconds to see its shortcut. Change the delay under Settings. In note text, use Cmd/Ctrl with B, I, U or K for bold, italic, underline or links. Add Shift with period or comma to enlarge or shrink text. Cmd/Ctrl+Shift+7, 8 and 9 create numbered lists, bullets and checklists. Tab and Shift+Tab indent and outdent, as do Cmd/Ctrl+] and Cmd/Ctrl+[. Cmd/Ctrl+P previews the note. Add Shift for a selection.

## Selecting translations and map regions

Use **Split** to see the map and sequence together. Ctrl/Cmd+K accepts a one-based position, an exact base string, an open filename or a command.

- Click a colored amino acid to select its three bases. Either half of a wrapped codon selects the same three bases. In the six-frame display, click the amino acid letter.
- Click the translation name at the left of a row or double-click a colored amino acid to select its entire feature. Right-click the name or a residue to open the sequence menu for that range.
- Click a map label or drag along a backbone. Split view reveals the selected region. Click Start or End in the status bar to return to the selection.
- Map selections use a single continuous interval between coordinates. They cannot wrap across the circular origin.

Shift-click another residue in the same translation or reading frame to select a range of whole codons. The first residue stays fixed until a new selection starts. Right-click a translated residue to toggle numbering, copy the full region as amino acids or coding-strand bases, or open the Translate dialog for the whole feature. Ordinary Copy acts on the current selection.

The **Tracks** menu controls sequence tracks, map labels and annotations. In Split view, choose a linear or circular map. Cut site visibility applies across both panes. Save a named preset in Tracks to recall visibility, spacing, map style and layout on this device.

The **Insert** dropdown contains annotation, primer, translation and new record commands. Right-click a selection for Copy and Copy special. Right-click a primer in the editor, linear map or Primers panel to detach it from the active record. Repository entries are retained. Primer letters outside the outlined runs indicate unpaired ends or differences. In the creation preview, matches have a blue background, mismatches are red and the overhang is gray. A selection pins the annotation to its 3′ coordinate. An annotation records the chosen position and does not validate binding. Selecting the entire record and replacing it with a shorter sequence invokes the automatic site search unless you set Overhang manually.

Click a primer name in the Primers panel to select its first binding site. For multiple sites, choose a position in **Binds**. Right-click an arrow and choose **Show primer** to focus its entry. Shift-click a second primer, annotation or map label to select both regions and the bases between them. Further Shift-clicks keep the first region fixed.

## Reviewing saved primers and exporting files

Open **Primers → Attach from Primer Sheet** or **Attach from sheet** in the Primers panel. The picker combines the repository and open documents, with one row per distinct sequence. Choose an open notebook table, paste spreadsheet cells, or open a CSV or TSV file. Use Name and Sequence column headings. Only checked new rows are attached. Matching repository entries keep their saved names and links.

Expand a result to compare the two strings. The review compares the whole entry against both strands, counts substitutions and individual gap characters separately, and shows the first best match per strand with a count of tied starts. Limits range from 0 to 8 each and last for the session. Ambiguity codes are compared literally. Sheet review leaves automatic map arrows under Ligate’s existing exact 3′ match rule. A review match may have no arrow, and a primer with a tail can have an arrow without a full-length match.

Open **Export files** on the inspector toolbar to download GenBank, FASTA or a CSV of attached primers. GenBank includes hidden annotations. Use the repository's CSV export for the whole library. Save these files before closing the app.

## Notebook tables

Drag or Shift-click to extend a range. Copy and paste rectangular ranges, or use **Fill down** and **Fill right** to repeat the first row or column. **Full screen** expands a table. The disclosure arrow collapses it without removing it from printouts. Print preview supports Letter, A4 and Legal paper in either orientation.

The **Translations** filter in Annotations lets you hide individual translations while keeping their annotation bars. Switch back to annotations to hide the feature in both views. Visibility changes leave the saved record intact.

Use **Copy to…** to name a copy and choose its destination. Use the zoom buttons on a plasmid map and click the percentage to fit the whole map. The notebook's **Align** control applies to the selected cells and carries over to saved notes and print.


## Importing a project archive

Choose **File Explorer → Set path** before a large import. Drop a project ZIP on **Import ZIP or folder** in File Explorer, or click to browse. A folder picker also accepts an extracted directory. Inspect the paths and warnings, choose a parent and name the new folder. The import creates the folder tree in one undoable action. Supported sequences become editable records. Other files, including PDF and HTML exports, are preserved as downloadable attachments inside notebook entries. Empty folders are omitted. The importer reads up to 1,000 ZIP entries and 200 MB per batch. It does not sign in or synchronize.

## Saved versions and Undo

Right-click a tab and choose **Version history**, or open the sequence History panel. **Open copy** restores a snapshot to a separate tab. Changed records are versioned on autosave. **File → Save** also records a manual version. Project snapshots use the **Ligate versions** folder and the project index. Local history uses IndexedDB in this browser profile. Snapshots can contain sensitive data and consume storage as they accumulate. History starts when this build saves a record. Keep the whole project folder together when backing it up.

Undo and Redo in the top bar cover edits, selections, display options, zoom, rotation and navigation within the current session. They cannot recall downloads, print jobs or previously written version files.

## Navigation and files

- Use the sidebar **+ New** button and type to search commands. **Insert → New AA sequence** opens a forward or reverse translation.
- Sequence rulers mark every twentieth base. Drag an amber selection by either triangular endpoint. Click a translation line to select its full range, or click a residue to select its codon. Right-click a line, residue, position, label or Translations panel row and choose **Delete translation** to remove the translation while keeping the coding feature, DNA and linked protein files. Undo restores it.
- Each map has its own zoom slider, buttons and pinch support. Click the percentage to reset. Scroll to rotate a plasmid. At 200% the circle becomes an arc centered on the selected range. Zoom further to see individual bases. Scroll through the arc to move across the origin. Shift-scroll to pan a zoomed view.
- Hover over a primer to see details. Click to pin its card, then click its name to open the panel. **Attach from sheet** shows the source, destination, and a searchable grid. Extra spreadsheet columns are for review only.
- Under **Alignments → Create alignment**, drop files or browse. Compare sequences can combine imported files and project records.

## Moving a workspace

Wait for **Saved** and close Ligate before moving the workspace. Keep its index and versions directory with it. Choose the new location in File Explorer. If you reorganized individual files externally, Ligate checks missing paths against record IDs on reopen. It stops if a record is missing or ambiguous. For details see [moving and renaming](../FILE_FORMAT.md#moving-and-renaming).

## Navigating and editing a workspace

- In File Explorer, use arrow keys to navigate, Enter to open, and the crosshair to reveal the active file. **Project import help** walks through export, conversion, and where records will be saved.
- **Option+F** opens search. Use **All files** to browse projects, subfolders and individual files. **Current file** follows the active tab. Choosing a named file keeps the search on that record. Use Files for names, Features for annotations and attached primer names, or Bases for DNA and RNA. Bases accepts short queries.
- Zoom in on either map to see bases. Click between letters and move with Left and Right. Shift extends the selection. In Sequence Map, right-click a cursor to insert bases or a DNA file, or change the numbering origin on a circular record. Inserting a file copies its bases only.
- Option+C, Option+X and Option+V are sequence clipboard shortcuts. The standard Command and Ctrl shortcuts remain available.
- Open the book icon for global and project primer repositories. See [storage details](../FILE_FORMAT.md#primer-repositories).
- **Settings → Autosave** controls the timer. With autosave off, use Save before closing. Browser-only recovery follows the same setting.

## Repository spreadsheet and settings

Global is the default for every project in a workspace. Right-click a project and choose **Primer directory** to open its repository or assign a folder. Choose **This project** for a project-specific collection, or choose the same folder for multiple projects to share a collection. Assignments follow folder IDs through renames. Changing the default leaves existing primers in place.

Use **Set path** in File Explorer to connect a local workspace. On save, Global writes `Primers.csv` at its root and other nonempty repositories write `Primers.csv` in their respective folders. Keep the workspace index with the CSVs and back up the workspace. Browser-only storage can be cleared.

Open the book in the left rail, choose a repository, then use the diagonal arrow to expand the spreadsheet. Edit names, sequences, notes and imported columns directly. Up and Down move between rows. Choose **Bulk upload** and drop one CSV or TSV into the dashed box, browse for a file, or paste cells from Excel or Google Sheets. Paste Name and Sequence as two columns, with or without headers. Use headers for additional columns. Check the preview before importing. Duplicate sequences in the chosen repository are skipped. The ••• menu offers **Export CSV**, which includes the additional columns. For an Excel workbook, copy the cells or save the sheet as CSV first.

The gear opens General, Sequence, Maps, Search and Shortcuts. Dark mode, icon hover delay, copy previews, track visibility and search defaults are saved locally on this device. The linear map accepts Left and Right at overview and base resolution. Click the backbone or a gap between letters to focus it. Hold Shift to extend the selection.

### Editing the primer spreadsheet

Drag across cells or hold Shift and use the arrow keys to select a rectangle. Copy with Cmd+C or Ctrl+C to paste the range into another spreadsheet. Press Escape to clear the selection.

Start typing in the last row to reveal another blank row. Enter or leave the row to save a valid record. An incomplete draft stays temporary until it has a valid sequence. Finish it before closing the library or switching repositories.

Drag a numbered handle to move a row, or focus the handle and press Alt+Up or Alt+Down. Changing the order affects only the current repository. When filtering, hidden rows keep their positions. Choose **Repository actions → Sort by name** to restore automatic name sorting.

Click **+** in the header to add a text column. Click a heading to sort the repository, drag it to move it, or drag its right edge to resize. Use **Repository actions → Manage columns** to hide or restore columns. Layout preferences stay on this device. Hiding a column keeps its data in the CSV.

Right-click a saved row or click its number. **Copy** puts visible cells on the clipboard in display order. **Duplicate** makes an independent record. **Attach to sequence…** links the row to a DNA document. **Move to repository…** preserves links. **Delete** leaves attached copies in their documents and removes the library link. View binding information in the sequence's Primers panel.

### Views and multi-row editing

- **Bulk upload → Map header columns** treats the first row as headers. Choose the name and sequence columns, then check the preview before importing.
- Add a column using **+**. Choose text, number, checkbox or dropdown. For a dropdown, separate choices with commas. Expanded view freezes the first visible data column by default. Change this under **Manage columns**.
- Drag across saved rows in Notes or custom fields and press Cmd+D or Ctrl+D to copy the top row down the selection. Undo reverses the group.
- Open **… → Filters & views**, choose a column, enter a search and save a named view. The view remembers the filter and column layout. Selecting a text metadata column allows case-insensitive replacement across matching rows after confirmation. Clear filters with **×**.

### Reviewing a batch before import

Check the blue filenames under the drop zone. Use **×** on a row to exclude that file and all its records from the pending import. The original stays untouched. If the folder already exists, choose the suggested name or enter your own.

GenBank primer features with a readable saved sequence in a sequence qualifier or a `sequence:` note and a compatible interval appear under **Primers** and on the primer track. They belong to the document. Canvas does not copy them to a repository. More than three overlapping rows on one strand fold down to two rows. Click **more primers** to expand the stack. For saved sequences longer than the interval, the extra leading letters are displayed as a 5′ overhang.

Entries with missing sequences or unsupported locations stay in Annotations. When a record has five or more remaining annotations typed as `primer` or `primer_bind`, Canvas starts with those annotations hidden. Click the hidden count to reveal them, or use **Tracks → Primer annotations**. These annotations remain in the document and do not populate the primer library. In **Annotations**, search by name or filter by type and choose **Hide matches** or **Show matches** to change the group in one step.

## Example provenance

Canvas ships pUC19 locally. Use **New → DNA / RNA sequence → Open pUC19 example** to open an independent copy. Existing files and saved workspaces keep their original data.

- The bases and numbering follow [GenBank M77789.2](https://www.ncbi.nlm.nih.gov/nuccore/M77789.2), accessed through a [mirror of the GenBank flat file](https://github.com/jperkel/gb_read/blob/main/puc19.gb). See the [GenBank data policy](https://www.ncbi.nlm.nih.gov/genbank/about/).
- Seven display labels use feature boundaries from this [annotated pUC19 reference](https://www.stratech.co.uk/wp-content/uploads/2023/07/pUC19-CFF-1.pdf#page=2). The two circular sequences match exactly after reversing strand and adjusting the origin. The bundled file uses the GenBank orientation.
- [Addgene’s vector database](https://www.addgene.org/vector-database/4497/) identifies M77789 as pUC19. The [#50005 listing](https://www.addgene.org/50005/) is provided for context. The example is independent of the login-required verification file.
