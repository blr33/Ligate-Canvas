# Workspace tools

Open **Workspace** in the top bar. Use **Files** to switch between recent records, favorites and all files. **Details** edits custom fields, which become columns in Files. It also lists notebook entries linked to the current record. Drag a document tab into the editor to open a companion preview.

**Trash** moves a record into a managed folder and remembers its original folder. Restore returns it there or to the root if the folder is gone. Trashed records remain in the workspace and backups. Read-only mode blocks changes to record data during this session. It does not set operating system permissions. Pending saves from before locking can still finish.

**Health** checks the current workspace for duplicate sequence text, missing notebook links, missing folders and unavailable history. The disk check reports the first changed or missing managed file. Fix that conflict and run the check again. Ordinary background checks use modification times and sizes where available. Save-time content checks remain in place.

**Backups** writes an independent, reopenable workspace to an empty folder you choose. Use a separate drive or a folder outside the source workspace. The first backup runs immediately. Its own history begins with that snapshot. Choose an interval to repeat while this workspace remains open. When you restart, choose another empty folder to begin a new backup series. There is no automatic deletion. For a portable copy with existing disk history, export a ZIP. If snapshots are missing, you can explicitly omit them without changing the source. Browser-only ZIP exports include current records only.

Browser recovery uses IndexedDB. A small compatibility copy may also be kept in local storage. Clearing site data can erase both. Choose a disk folder before relying on local files. Reopen a disk workspace using the folder picker after restarting. Tabs, view, zoom and sequence or notebook scroll positions are device preferences.

If a managed Primers.csv differs on reopen, review both lists. Cancel leaves the workspace unchanged. Keeping the workspace or adding new rows preserves the external CSV in a dated backup directory before regenerating the spreadsheet. Matching name and sequence pairs keep existing metadata. Changed sequences under the same name become independent records. There is no automatic deletion or relinking.

Open history and use **Compare** against the current record, or **Pin** a saved version and compare another version against it. Sequence previews start at the first changed position. Long values are abbreviated. For a confirmed edit crossing a circular origin the first surviving position becomes position 1. Undo restores the prior numbering.

## Maintaining the two editions

Ligate owns the shared workspace modules. Canvas vendors a copy to keep offline builds independent. With the two checkouts side by side, run `node scripts/workspace-core.mjs` from either checkout to check for differences. In Canvas, run `node scripts/workspace-core.mjs ../Ligate --sync` to overwrite the listed shared files from Ligate after reviewing local changes. Run the tests in both checkouts. Product-specific restoration and favorites live in `src/ui/workspaceAdapter.ts`.
