import { JOIN_MAX_AGE_MS } from '../limits';
import { describe, expect, it } from 'vitest';
import {
  commitTo,
  compareCode,
  joinExpired,
  newJoinKeys,
  openSecret,
  publicKeyText,
  revealMatches,
  sealSecret,
  secretOf,
} from './join';

describe('joining with a confirmation', () => {
  const secret = { key: 'S0VZ', keyCheck: '{"kind":"code"}', encryption: 'key' as const };

  it('shows the same code on both sides, made from both public keys and the join', async () => {
    const request = await publicKeyText(await newJoinKeys());
    const offer = await publicKeyText(await newJoinKeys());
    const a = await compareCode(request, offer, 'join-1');
    expect(a).toMatch(/^\d{3} \d{3}$/);
    expect(await compareCode(request, offer, 'join-1')).toBe(a);
    const other = await publicKeyText(await newJoinKeys());
    expect(await compareCode(other, offer, 'join-1')).not.toBe(a);
    // Another join, the same keys: another code.
    expect(await compareCode(request, offer, 'join-2')).not.toBe(a);
  });

  it('the request binds the new one to its key', async () => {
    const pub = await publicKeyText(await newJoinKeys());
    const commit = await commitTo(pub);
    expect(commit).toMatch(/^[0-9a-f]{64}$/);
    expect(await revealMatches(commit, pub)).toBe(true);
    expect(await revealMatches(commit, await publicKeyText(await newJoinKeys()))).toBe(false);
  });

  it('hands the key over to the one that asked, and to nobody else', async () => {
    const request = await newJoinKeys();
    const offer = await newJoinKeys();
    const answer = await sealSecret(offer, await publicKeyText(request), secret);
    expect(JSON.stringify(answer)).not.toContain('S0VZ');
    expect(await openSecret(request, await publicKeyText(offer), answer)).toEqual(secret);
    const intruder = await newJoinKeys();
    await expect(openSecret(intruder, await publicKeyText(offer), answer)).rejects.toThrow();
  });

  it('an answer that is damaged or not for these keys is no answer: the join goes on waiting', async () => {
    const request = await newJoinKeys();
    const offer = await newJoinKeys();
    const offerPub = await publicKeyText(offer);
    const answer = await sealSecret(offer, await publicKeyText(request), secret);
    expect(await secretOf(JSON.stringify(answer), request, offerPub)).toEqual(secret);
    expect(await secretOf(undefined, request, offerPub)).toBeUndefined();
    expect(await secretOf('{"iv":', request, offerPub)).toBeUndefined();
    expect(await secretOf('{"iv":1,"data":2}', request, offerPub)).toBeUndefined();
    expect(await secretOf('{"iv":"!!","data":"!!"}', request, offerPub)).toBeUndefined();
    // Made for someone else's key.
    const foreign = await sealSecret(offer, await publicKeyText(await newJoinKeys()), secret);
    expect(await secretOf(JSON.stringify(foreign), request, offerPub)).toBeUndefined();
    // Sealed for these keys, but no secret inside.
    const odd = await sealSecret(offer, await publicKeyText(request), {
      key: 'x',
    } as unknown as typeof secret);
    expect(await secretOf(JSON.stringify(odd), request, offerPub)).toBeUndefined();
  });
});

describe('when a join has expired', () => {
  const NOW = 1_000_000_000_000;

  it('a request: too old, or stamped further ahead than clocks differ', () => {
    expect(joinExpired({ createdAt: NOW - 1000 }, NOW)).toBe(false);
    expect(joinExpired({ createdAt: NOW - JOIN_MAX_AGE_MS - 1 }, NOW)).toBe(true);
    expect(joinExpired({ createdAt: NOW + 30 * 1000 }, NOW)).toBe(false);
    expect(joinExpired({ createdAt: NOW + 10 * 60 * 60 * 1000 }, NOW)).toBe(true);
  });

  it('without a readable request: only when its age is known and old', () => {
    expect(joinExpired({}, NOW)).toBe(false);
    expect(joinExpired({ modified: NOW - 1000 }, NOW)).toBe(false);
    expect(joinExpired({ modified: NOW - JOIN_MAX_AGE_MS - 1 }, NOW)).toBe(true);
  });
});
