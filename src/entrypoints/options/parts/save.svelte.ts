/**
 * The "Saved" note in the settings page's header, shared by every part that writes a
 * setting: every page of the settings shows the same note.
 */
export const savedNote = $state({ visible: false });
let timer: ReturnType<typeof setTimeout> | undefined;

/** Waits for a write, then shows "Saved" briefly. */
export async function save(write: Promise<unknown>): Promise<void> {
  await write;
  savedNote.visible = true;
  clearTimeout(timer);
  timer = setTimeout(() => {
    savedNote.visible = false;
  }, 1500);
}
