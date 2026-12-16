import { describe, expect, it } from 'vitest';
import { createUnseenNotices } from './unseen-notices';

const notice = (message: string, transient = false) => ({
  type: 'notice' as const,
  message,
  ...(transient ? { transient } : {}),
});

function setup(open = false) {
  const view = { open };
  const shown: string[][] = [];
  const notices = createUnseenNotices({
    seen: () => view.open,
    show: (unseen) => shown.push(unseen.map((n) => n.message)),
  });
  return { view, shown, notices };
}

describe('notices of work whose window is closed', () => {
  it('shows once at the end what no open view showed, but no mere confirmation', async () => {
    const { notices, shown } = setup();
    const given = await notices.during(async () => {
      notices.said(notice('refused'));
      notices.said(notice('moved', true));
      expect(shown).toEqual([]);
      return 7;
    });
    expect(given).toBe(7);
    expect(shown).toEqual([['refused']]);
  });

  it('leaves alone what an open view shows, and what is said outside such work', async () => {
    const { notices, shown, view } = setup(true);
    await notices.during(async () => notices.said(notice('refused')));
    view.open = false;
    notices.said(notice('later'));
    await notices.during(async () => undefined);
    expect(shown).toEqual([]);
  });

  it('shows it when the work fails too, and passes the failure on', async () => {
    const { notices, shown } = setup();
    const work = notices.during(async () => {
      notices.said(notice('refused'));
      throw new Error('broken');
    });
    await expect(work).rejects.toThrow('broken');
    expect(shown).toEqual([['refused']]);
  });
});
