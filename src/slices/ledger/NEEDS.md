# What ledger needs from the spine

Nothing blocks the slice.

- The file picker is a plain `<input type="file">` read with `File.text()`. Check once that it opens in the Tauri window; if it does not, the slice needs `platform.files.pick()` (a dialog that returns the text of a chosen file).
