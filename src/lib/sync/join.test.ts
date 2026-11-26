import { JOIN_MAX_AGE_MS, MAX_JOIN_NAME_LENGTH } from '../limits';
import { HOSTILE } from '../test/hostile';
import { describe, expect, it } from 'vitest';
import {
  commitTo,
  compareCode,
  isJoinAnswer,
  isJoinOffer,
  isJoinReveal,
  isJoinRequest,
  joinExpired,
  JOIN_OLDER,
  JOIN_SEAL,
  newJoinKeys,
  openSecret,
  publicKeyText,
  revealMatches,
  sealSecret,
  secretOf,
  type JoinAnswer,
} from './join';
import { requireCurrent } from './join-steps';
import { fromBase64, toBase64 } from './format';

/**
 * An answer as Tab-Bat before 0.48.12 made it: what both keys share as the key itself, no
 * additional data, no `v`.
 */
async function olderAnswer(
  own: CryptoKeyPair,
  requestPub: string,
  secret: object,
): Promise<JoinAnswer> {
  const other = await crypto.subtle.importKey(
    'raw',
    fromBase64(requestPub),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const key = await crypto.subtle.deriveKey(
    { name: 'ECDH', public: other },
    own.privateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(JSON.stringify(secret)),
  );
  return { iv: toBase64(iv), data: toBase64(new Uint8Array(data)) };
}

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
    const answer = await sealSecret(offer, await publicKeyText(request), secret, 'join-1');
    expect(answer.v).toBe(JOIN_SEAL);
    expect(JSON.stringify(answer)).not.toContain('S0VZ');
    expect(await openSecret(request, await publicKeyText(offer), answer, 'join-1')).toEqual(secret);
    const intruder = await newJoinKeys();
    await expect(
      openSecret(intruder, await publicKeyText(offer), answer, 'join-1'),
    ).rejects.toThrow();
  });

  it('an answer opens only for the join whose code was compared', async () => {
    const request = await newJoinKeys();
    const offer = await newJoinKeys();
    const answer = await sealSecret(offer, await publicKeyText(request), secret, 'join-1');
    await expect(
      openSecret(request, await publicKeyText(offer), answer, 'join-2'),
    ).rejects.toThrow();
    // Taken for an answer of a version before 0.48.12, it does not open either.
    const unmarked = { iv: answer.iv, data: answer.data };
    await expect(
      openSecret(request, await publicKeyText(offer), unmarked, 'join-1'),
    ).rejects.toThrow(JOIN_OLDER);
  });

  it('a request or an answer of a Tab-Bat before 0.48.12 is refused as such', async () => {
    const request = await newJoinKeys();
    const offer = await newJoinKeys();
    const offerPub = await publicKeyText(offer);
    // An older device with the key answers: refused, also where a join waits for its answer.
    const old = await olderAnswer(offer, await publicKeyText(request), secret);
    await expect(openSecret(request, offerPub, old, 'join-1')).rejects.toThrow(JOIN_OLDER);
    await expect(secretOf(JSON.stringify(old), request, offerPub, 'join-1')).rejects.toThrow(
      JOIN_OLDER,
    );
    // A request without `seal` (or another one): nothing goes out for it.
    expect(() => requireCurrent({})).toThrow(JOIN_OLDER);
    expect(() => requireCurrent({ seal: 1 })).toThrow(JOIN_OLDER);
    expect(() => requireCurrent({ seal: JOIN_SEAL })).not.toThrow();
  });

  it('an answer that is damaged or not for these keys is no answer: the join goes on waiting', async () => {
    const request = await newJoinKeys();
    const offer = await newJoinKeys();
    const offerPub = await publicKeyText(offer);
    const answer = await sealSecret(offer, await publicKeyText(request), secret, 'j');
    expect(await secretOf(JSON.stringify(answer), request, offerPub, 'j')).toEqual(secret);
    expect(await secretOf(undefined, request, offerPub, 'j')).toBeUndefined();
    expect(await secretOf('{"iv":', request, offerPub, 'j')).toBeUndefined();
    expect(await secretOf('{"iv":1,"data":2}', request, offerPub, 'j')).toBeUndefined();
    expect(await secretOf('{"iv":"!!","data":"!!","v":2}', request, offerPub, 'j')).toBeUndefined();
    // Made for someone else's key.
    const foreign = await sealSecret(offer, await publicKeyText(await newJoinKeys()), secret, 'j');
    expect(await secretOf(JSON.stringify(foreign), request, offerPub, 'j')).toBeUndefined();
    // Made for another join.
    expect(await secretOf(JSON.stringify(answer), request, offerPub, 'k')).toBeUndefined();
    // Sealed for these keys, but no secret inside.
    const odd = await sealSecret(
      offer,
      await publicKeyText(request),
      { key: 'x' } as unknown as typeof secret,
      'j',
    );
    expect(await secretOf(JSON.stringify(odd), request, offerPub, 'j')).toBeUndefined();
  });

  it('a revealed text that is no public key does not fit, and does not throw', async () => {
    const commit = 'c'.repeat(64);
    for (const pub of ['%%%', '', 'x', 'x'.repeat(88), `${'A'.repeat(87)}=`]) {
      expect(await revealMatches(commit, pub), pub).toBe(false);
    }
  });
});

describe('the files of a join are checked for form and length', () => {
  const pub = `${'p'.repeat(87)}=`;
  const samples = {
    request: {
      guard: isJoinRequest,
      value: { id: 'r-1', commit: 'c'.repeat(64), name: 'n', browser: 'b', createdAt: 1, seal: 2 },
    },
    offer: { guard: isJoinOffer, value: { pub, name: 'n', createdAt: 1 } },
    reveal: { guard: isJoinReveal, value: { pub } },
    answer: { guard: isJoinAnswer, value: { iv: 'i'.repeat(16), data: 'dddd', v: 2 } },
  };
  /** Fields with one form only: nothing hostile fits. */
  const STRICT = new Set(['commit', 'pub', 'iv']);

  it('each takes its own, also without the newer fields', () => {
    for (const [name, { guard, value }] of Object.entries(samples)) {
      expect(guard(value), name).toBe(true);
    }
    expect(isJoinRequest({ ...samples.request.value, seal: undefined })).toBe(true);
    expect(isJoinAnswer({ iv: 'i'.repeat(16), data: 'dddd' })).toBe(true);
    expect(
      isJoinRequest({ ...samples.request.value, name: 'n'.repeat(MAX_JOIN_NAME_LENGTH) }),
    ).toBe(true);
  });

  it('every hostile value in every field', () => {
    for (const [name, { guard, value }] of Object.entries(samples)) {
      for (const hostile of HOSTILE) {
        expect(guard(hostile.value), `${name} = ${hostile.name}`).toBe(false);
        for (const key of Object.keys(value)) {
          const taken = guard({ ...value, [key]: hostile.value });
          const label = `${name}.${key} = ${hostile.name}`;
          const text = hostile.value;
          if (STRICT.has(key)) expect(taken, label).toBe(false);
          else if (key === 'createdAt') expect(taken, label).toBe(Number.isFinite(text));
          else if (key === 'seal' || key === 'v') {
            expect(taken, label).toBe(
              text === undefined || (Number.isSafeInteger(text) && (text as number) >= 0),
            );
          } else if (typeof text !== 'string') expect(taken, label).toBe(false);
          else if (key === 'name' || key === 'browser') {
            expect(taken, label).toBe(text.length <= MAX_JOIN_NAME_LENGTH);
          } else if (taken) {
            // An id or sealed data: base64 letters of a bounded length; an id is never a path.
            expect(text, label).toMatch(/^[0-9A-Za-z+/=-]{1,65538}$/);
            if (key === 'id') expect(text, label).toMatch(/^[0-9A-Za-z-]{1,64}$/);
          }
        }
      }
    }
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
