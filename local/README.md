# local/

Everything in this folder stays on your own computer: git ignores it (except this file).

| Folder or file      | What goes there                                                                               |
| ------------------- | --------------------------------------------------------------------------------------------- |
| `out/`              | Finished builds that a browser loads (`chrome/dev`, `chrome/stable`, `firefox/dev`, `store/`) |
| `store/`            | Pictures for the store listings (`npm run screenshots`)                                       |
| `data/`             | Real browsing data: sync folder, export files, diagnostic logs                                |
| `review/<n>/`       | Reports and notes of review number n                                                          |
| `security/`         | Security findings that are not public                                                         |
| `design/<topic>/`   | Drafts and pictures to choose from                                                            |
| `notes/<topic>/`    | Concepts, research, guides, texts                                                             |
| `briefs/`           | Task descriptions for AI agents                                                               |
| `tools/`            | Own helper scripts and records of their runs                                                  |
| `scratch/<task>/`   | Throwaway files of one task                                                                   |
| `github-app/`       | The GitHub app that writes issues and pull requests                                           |
| `STATUS.md`         | Where the work stands                                                                         |
| `publish-terms.txt` | Terms that must not be published (`npm run check:publish`)                                    |

Rules:

- Nothing new goes directly under `local/`. A new kind of file goes into one of the folders above; a new folder gets its line here first.
- Real browsing data only in `data/`, and it is deleted once it is no longer needed.
- `scratch/` is emptied after each release.
