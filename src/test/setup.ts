import { afterEach } from 'vitest';
import { setLocale } from '@/lib/i18n/locale';
import { checkUnchanged } from '@/lib/lists/record-store';
import type { ListRecord } from '@/lib/lists/replica';

// Unit tests check the English texts, whatever the language of the machine.
setLocale('en');

/** A record as text, its maps written out: what a stored one and one in memory compare by. */
const asText = (record: ListRecord | undefined) =>
  JSON.stringify(record, (_key, value: unknown) =>
    value instanceof Map ? [...(value as Map<unknown, unknown>)] : value,
  );

// Every edit that writes nothing because the record did not change, in every test (the list
// sync's, the interrupted rounds', "nothing lost"): the stored record must be the same. A
// change made in place that does not say so (`changedInPlace`) would otherwise be lost
// without a word. Collected, not thrown: the round would catch it as a list's error.
const unchangedButDifferent: string[] = [];
checkUnchanged(async (record, database) => {
  const stored = await database.load(record.listId);
  if (asText(stored) !== asText(record)) unchangedButDifferent.push(record.listId);
});
afterEach(() => {
  const found = unchangedButDifferent.splice(0);
  if (found.length > 0) {
    throw new Error(`records left unwritten though they changed: ${found.join(', ')}`);
  }
});
