# 0106. A backup of the server is put back by a command, as a new database

Status: accepted; adds to [0025](0025-tab-bat-server.md) and [0055](0055-server-reports-its-limits.md)

## Context

The README told whoever runs the server to copy a backup over the data file. The server keeps its newest writes in a `-wal` file next to the data file, and after a hard stop (the case in which a data file turns out damaged) that file is still there. SQLite applies it to whatever file has the name: the copied backup was reported as damaged too, or its content was the old one again, without a word. The id that tells the devices "positions start again" ([0055](0055-server-reports-its-limits.md)) was given to a backup once, when it was made: the same backup put back twice, or a plain copy of the file, kept an id the devices knew.

## Decision

- A backup is put back with `tab-bat-server restore <file>`. Copying by hand is not a supported way; the README and the message of a data file that cannot be opened name the command.
- The command refuses while a server has the data file open (asked through SQLite's own lock, which the server holds for as long as it runs).
- The backup is read through SQLite and checked under another name before the data file is touched; a backup that cannot be read changes nothing. The backup file itself stays as it is.
- What is in place is moved aside with its `-wal`, not deleted (`<file>.replaced-<date>-<time>`): it holds what was written after the backup, and whoever runs the server decides when it goes ([0003](0003-keep-when-in-doubt.md)).
- Every restore gives the database a new id, also the second from the same backup and one from a plain copy of the file.
- The command asks first, like the ones that delete; `--yes` skips the question.

## Rejected alternatives

- Only telling the reader to delete `-wal` and `-shm` first: a step by hand at the moment things already went wrong, and the id stays a known one.
- Deleting what is in place: after a restore that turns out to be the wrong backup, nothing would be left of the newer state on the server.
- Asking the running server over its port whether it runs: says nothing when the command runs in another container or the server listens elsewhere. The lock on the file is where the two meet.
- The server restoring by itself at the start when its file is damaged: which backup is the right one is not the server's to decide.

## Consequences

- With Docker the command runs in a container of its own while the server's is stopped (`docker run --rm -it -v … tab-bat-server tab-bat-server restore …`); `docker exec` needs the running container.
- The files moved aside take space until they are deleted by hand.
- Asking for the lock opens the data file once: on a file nobody has open, what is in its `-wal` is written into it, as at every start.
- A data file too damaged to be opened cannot say whether a server has it open. Such a file no server starts on; on Windows the file cannot be moved while it is open anyway.
- The sentence in 0055 that a database restored from a plain copy keeps its id holds only for a copy put in place by hand.
