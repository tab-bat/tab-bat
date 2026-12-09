// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { chooseLinkLabel, linkLabelsInPage } from './link-label';

describe('the label of a link', () => {
  it('takes the lowest rank, the first in the page among equals, on one line', () => {
    const candidates = [
      { rank: 3, text: 'Logo' },
      { rank: 1, text: '  Episode 12:\n  the return ' },
      { rank: 1, text: 'Later text' },
      { rank: 2, text: 'An aria label' },
    ];
    expect(chooseLinkLabel(candidates, 1000)).toBe('Episode 12: the return');
    expect(chooseLinkLabel([{ rank: 0, text: 'A title' }, ...candidates], 1000)).toBe('A title');
    expect(chooseLinkLabel([{ rank: 1, text: 'abcdef' }], 3)).toBe('abc');
  });

  it('nothing when the page gave nothing usable', () => {
    expect(chooseLinkLabel([], 1000)).toBeUndefined();
    expect(chooseLinkLabel([{ rank: 1, text: '  \n ' }], 1000)).toBeUndefined();
    expect(
      chooseLinkLabel([null, 'x', { rank: '1', text: 'a' }, { rank: 1 }], 1000),
    ).toBeUndefined();
    expect(chooseLinkLabel(undefined, 1000)).toBeUndefined();
    expect(chooseLinkLabel({ rank: 1, text: 'a' }, 1000)).toBeUndefined();
  });

  it('reads every link with the same address: a thumbnail without text, its title beside it', () => {
    document.body.innerHTML = `
      <a href="https://v.example/watch?v=1"><img alt="Thumbnail" src="t.png"></a>
      <a href="https://v.example/watch?v=2">Another video</a>
      <a href="https://v.example/watch?v=1" aria-label="Episode 1 by Someone, 3 views">Episode 1</a>`;
    const found = linkLabelsInPage('https://v.example/watch?v=1');
    expect(found.map((c) => c.text)).not.toContain('Another video');
    expect(chooseLinkLabel(found, 1000)).toBe('Episode 1');
  });

  it('takes a link to the same page with parameters of its own, after the exact ones', () => {
    document.body.innerHTML = `
      <a href="https://v.example/watch?v=1&pp=abc"><img src="t.png"><span>12:34</span></a>
      <a href="https://v.example/watch?v=1">Episode 1</a>
      <a href="https://v.example/watch?v=2">Episode 2</a>
      <a href="https://v.example/other?v=1">Elsewhere</a>`;
    const thumbnail = 'https://v.example/watch?v=1&pp=abc';
    // The thumbnail's own text is only the video's length: the title of the same video.
    expect(chooseLinkLabel(linkLabelsInPage(thumbnail), 1000)).toBe('Episode 1');
    // A page without parameters is not related to every link to it with some.
    document.body.innerHTML = `<a href="https://v.example/">Home</a><a href="https://v.example/?a=1">A</a>`;
    expect(linkLabelsInPage('https://v.example/?b=2')).toEqual([]);
  });

  it('puts the link under the pointer first, the one the menu was opened on', () => {
    document.body.innerHTML = `
      <a href="https://a.example/x">First</a>
      <a href="https://a.example/x" id="clicked">Clicked</a>`;
    const clicked = document.getElementById('clicked')!;
    const matches = Element.prototype.matches;
    const spy = vi.spyOn(Element.prototype, 'matches').mockImplementation(function (
      this: Element,
      selector: string,
    ) {
      return selector === ':hover' ? this === clicked : matches.call(this, selector);
    });
    expect(chooseLinkLabel(linkLabelsInPage('https://a.example/x'), 1000)).toBe('Clicked');
    spy.mockRestore();
    expect(chooseLinkLabel(linkLabelsInPage('https://a.example/x'), 1000)).toBe('First');
  });

  it("prefers a link's title, and falls back to an image's alt", () => {
    document.body.innerHTML = `
      <a href="https://a.example/x" title="The full title">Short</a>`;
    expect(chooseLinkLabel(linkLabelsInPage('https://a.example/x'), 1000)).toBe('The full title');
    document.body.innerHTML = `<a href="https://a.example/y"><img alt="A picture" src="p.png"></a>`;
    expect(chooseLinkLabel(linkLabelsInPage('https://a.example/y'), 1000)).toBe('A picture');
    document.body.innerHTML = `<a href="https://a.example/z"><img src="p.png"></a>`;
    expect(chooseLinkLabel(linkLabelsInPage('https://a.example/z'), 1000)).toBeUndefined();
  });

  it('takes only links with exactly this address, and related ones of the same origin', () => {
    document.body.innerHTML = `
      <a href="https://a.example/xy">Longer address</a>
      <a href="https://b.example/watch?v=1&pp=abc">Other site</a>
      <a href="https://a.example/x">Exactly</a>`;
    expect(linkLabelsInPage('https://a.example/x').map((c) => c.text)).toEqual(['Exactly']);
    expect(linkLabelsInPage('https://a.example/watch?v=1')).toEqual([]);
  });

  it('is bounded: in the number of links read and in the length of a label', () => {
    document.body.innerHTML = Array.from(
      { length: 100 },
      (_, i) => `<a href="https://a.example/x">Link ${i}</a>`,
    ).join('');
    expect(linkLabelsInPage('https://a.example/x')).toHaveLength(40);
    document.body.innerHTML = `<a href="https://a.example/y">${'w'.repeat(5000)}</a>`;
    expect(linkLabelsInPage('https://a.example/y')[0]!.text).toHaveLength(1000);
  });
});
