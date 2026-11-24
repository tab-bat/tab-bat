import { describe, expect, it } from 'vitest';
import {
  commitTo,
  compareCode,
  newJoinKeys,
  openSecret,
  publicKeyText,
  revealMatches,
  sealSecret,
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
});
