# 0094. The smaller shared values change by edits too; a mark of work to do comes first

Status: accepted; adds to [0051](0051-shared-state-changes-by-edits.md)

## Context

[0051](0051-shared-state-changes-by-edits.md) took the setter away from the lists, their status and the lists' records. The smaller values beside them kept theirs, and the same loss came back there:

- The times of the settings (`settingsTimes`) were read and written back whole by every change event. Of settings changed closely after each other only the last kept its time; the next round took the settings file's older values back for the others. An incoming setting had its time stored before its value: a stop in between left the old value with the newer time, which then went out as the newer one.
- The marks of key changes to send (`listsRekeyed`) were read and written back by the round ("done") and by the settings ("made private"): one could undo the other. The mark was written after the new key and the list: a stop in between left the storage locations sealed with the old key for good. A round that had read the marks took the mark away at its end also when the key had changed again meanwhile.
- The settings page wrote the lists' status as a whole record from its own copy, so the claim of 0051 ("the setter is gone") held for the background only.

## Decision

- Every stored value that more than one step changes is changed by an edit (`editValue(item, (now) => next)`, or the `edit…` function of `ListSettings`): the settings' times, the marks of key changes, the folded lists as the background changes them, the switch of the retired browser sync. Lint refuses `.setValue` on the lists, their status, the marks, the join requests, the removed devices, the deletion questions and the settings' times (`SHARED_SET_VALUE`), in the background and on pages.
- A page does not write shared state from its copy: the settings page asks the background for a list's status (`lists-status`), as it does for every other change of the lists. The background changes the status as it is there and gives new windows another list when theirs stops being active.
- A mark that says "still to do" is written before the change it stands for, the opposite of a mark that says "done" (rule 2): the mark of a key change comes before the new key is saved. A mark without its change only does the work once more.
- Such a mark is taken away only for the state the work started from. The lists controller counts a list's key changes while the background runs; a round notes the counts when it reads the marks (`rekeyedForRound`), and `rekeyDone` leaves the mark when the list's key changed since. The key change sets the mark again at its end, so one a round took away meanwhile is back.
- An incoming setting is stored value first, time last, and only if its time is still later than the time here, read after every stamp that waits to be written. A time here that is later when the incoming time is stored stays.
- Setting back to the defaults writes all chosen settings in one step.

## Rejected alternatives

- A counter or time stored inside each mark: it changes a stored format that other versions read, for a case that only exists while one background runs (a restart ends the round too).
- `editValue` on the settings page for the status: its queue holds only within one page or the background; two contexts would still read and write around each other.
- Checking in the round, after sending, that the key is still the one it sealed with: the round's side stays as it is, and the check sits with the one who changes the key.

## Consequences

- A key change that fails after the mark was set sends the list anew once without need.
- A setting changed here in the moment between the round's read and its write is kept, and goes out with its time of now.
- The mark of a key change survives a restart as before; the counts do not need to.
