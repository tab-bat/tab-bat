import { describe, expect, it } from 'vitest';
import { createUnseenNotices } from './unseen-notices';

const notice = (message: string) => ({ type: 'notice' as const, message });

function setup(open = false) {
  const view = { open };
  const shown: { messages: string[]; failed: boolean }[] = [];
  const notices = createUnseenNotices({
    seen: () => view.open,
    show: (unseen, failed) => shown.push({ messages: unseen.map((n) => n.message), failed }),
  });
  return { view, shown, notices };
}

describe('notices of work whose window is closed', () => {
  it('shows once at the end what the work said and no open view showed, nothing else', async () => {
    const { notices, shown } = setup();
    const given = await notices.during(async () => {
      notices.said(notice('refused'), 'failed');
      // A backup that failed meanwhile, a confirmation: not of this work.
      notices.said(notice('backup failed'), undefined);
      expect(shown).toEqual([]);
      return 7;
    });
    expect(given).toBe(7);
    expect(shown).toEqual([{ messages: ['refused'], failed: true }]);
  });

  it('tells a part that did not work from work that failed', async () => {
    const { notices, shown } = setup();
    await notices.during(async () => notices.said(notice('no group'), 'partly'));
    await notices.during(async () => {
      notices.said(notice('refused'), 'failed');
      notices.said(notice('no group'), 'partly');
    });
    await notices.during(async () => notices.said(notice('no group'), 'partly'));
    expect(shown).toEqual([
      { messages: ['no group'], failed: false },
      { messages: ['refused', 'no group'], failed: true },
      { messages: ['no group'], failed: false },
    ]);
  });

  it('leaves alone what an open view shows, and what is said outside such work', async () => {
    const { notices, shown, view } = setup(true);
    await notices.during(async () => notices.said(notice('refused'), 'failed'));
    view.open = false;
    notices.said(notice('later'), 'failed');
    await notices.during(async () => undefined);
    expect(shown).toEqual([]);
  });

  it('shows it when the work breaks off too, and passes the failure on', async () => {
    const { notices, shown } = setup();
    const work = notices.during(async () => {
      notices.said(notice('refused'), 'failed');
      throw new Error('broken');
    });
    await expect(work).rejects.toThrow('broken');
    expect(shown).toEqual([{ messages: ['refused'], failed: true }]);
  });
});
