import { describe, expect, it } from 'vitest';
import { applyEvents, Clock } from '../shared/crdt';
import { runDeletedBack, type Engine } from '../test/deleted-back';
import { exchange, newListRecord } from './replica';

const engine: Engine = { exchange, newListRecord, applyEvents, Clock };

describe('a deleted entry, while other devices delete, move and change what is around it', () => {
  for (const devices of [2, 3]) {
    it(`stays deleted, and all agree on the rest (${devices} devices)`, () => {
      for (let seed = 1; seed <= 120; seed++) {
        const run = runDeletedBack(seed, Array<Engine>(devices).fill(engine));
        const { back, lost, unsettled } = run;
        expect({ back, lost, unsettled }, `seed ${seed}\n${run.trace.join('\n')}`).toEqual({
          back: { window: [], group: [], tab: [] },
          lost: [],
          unsettled: [],
        });
      }
    });
  }
});
