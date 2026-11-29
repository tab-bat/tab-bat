import { describe, expect, it } from 'vitest';
import { filterTree, lowerPageTexts } from './filter';
import { editDistance, matcher, searchTerms } from './smart-search';
import { ROOT_ID, type NodeId, type TreeNode } from './types';

// Most queries are German on purpose: they check the German filler words
// ("der", "wo", "gelesen" ...); the page texts check typos in a German compound ("Raketenstart").

describe('searchTerms', () => {
  it('drops filler words in one’s own words', () => {
    expect(
      searchTerms('Der Tab, wo ich mir auf heise.de den Artikel über SpaceX angesehen habe', {
        smart: true,
      }),
    ).toEqual(['heise', 'spacex']);
  });

  it('keeps every word in the classic search, and all of them if all are filler', () => {
    expect(searchTerms('der Tab')).toEqual(['der', 'tab']);
    expect(searchTerms('der die das', { smart: true })).toEqual(['der', 'die', 'das']);
  });
});

describe('editDistance', () => {
  it('counts typos, swapped letters as one', () => {
    expect(editDistance('spacex', 'spacx', 1)).toBe(1);
    expect(editDistance('spacex', 'spaecx', 1)).toBe(1);
    expect(editDistance('spacex', 'nasa', 1)).toBe(2);
  });
});

describe('matcher', () => {
  const title = ['SpaceX launches Starship again', 'https://www.heise.de/news/spacex-123'];

  it('finds by the meaningful words, with typos, ranked by coverage', () => {
    const smart = matcher('wo ich auf heise über spacx gelesen habe', { smart: true });
    expect(smart.score(title)).toBeCloseTo(0.85);
    expect(matcher('heise spacex', { smart: true }).score(title)).toBe(1);
    expect(matcher('heise golem', { smart: true }).score(title)).toBe(0);
  });

  it('needs every word in the classic search', () => {
    expect(matcher('heise spacex').score(title)).toBe(1);
    expect(matcher('heise spacx').score(title)).toBe(0);
  });

  it('takes no typo in one, two, three or four letters: only from five on', () => {
    const smart = (query: string) => matcher(query, { smart: true });
    // Short queries match only where they are written as they are.
    expect(smart('x').score(['Example'])).toBe(1);
    expect(smart('q').score(['Example'])).toBe(0);
    expect(smart('ab').score(['Cabin'])).toBe(1);
    expect(smart('ac').score(['Abc news'])).toBe(0);
    expect(smart('ba').score(['Abc news'])).toBe(0);
    expect(smart('nwes').score(['Abc news'])).toBe(0);
    // Five letters: one typo counts.
    expect(smart('heies').score(['heise online'])).toBeCloseTo(0.7);
  });

  it('finds words in the page text, but only exactly', () => {
    const smart = matcher('raketenstart', { smart: true });
    expect(smart.score(['Title'], 'Der Raketenstart verlief gut')).toBe(1);
    expect(smart.score(['Title'], 'Der Raketenstarts verlief gut')).toBe(1);
    expect(smart.score(['Title'], 'Der Raketnstart verlief gut')).toBe(0);
  });
});

describe('filterTree in one’s own words', () => {
  function sample(): Map<NodeId, TreeNode> {
    const tab = (id: string, title: string, url: string): TreeNode =>
      ({
        id,
        type: 'tab',
        parentId: 'w',
        children: [],
        chromeTabId: null,
        url,
        title,
        pinned: false,
        active: false,
      }) as TreeNode;
    return new Map<NodeId, TreeNode>([
      [ROOT_ID, { id: ROOT_ID, type: 'root', parentId: null, children: ['w'] }],
      [
        'w',
        {
          id: 'w',
          type: 'window',
          parentId: ROOT_ID,
          children: ['a', 'b', 'c'],
          chromeWindowId: null,
          createdAt: 0,
        } as TreeNode,
      ],
      ['a', tab('a', 'Starship flies again', 'https://golem.de/x')],
      ['b', tab('b', 'SpaceX: Starship flies', 'https://heise.de/news/1')],
      ['c', tab('c', 'Recipes', 'https://example.com/')],
    ]);
  }

  it('ranks the best match first', () => {
    const result = filterTree(sample(), 'der Artikel auf heise über spacex starship', {
      smart: true,
    })!;
    expect([...result.hits]).toEqual(['b']);
    expect(result.scores?.get('b')).toBe(1);
  });

  it('adds tabs found by the page text', () => {
    const result = filterTree(sample(), 'spaceflight', {
      smart: true,
      pageText: lowerPageTexts(new Map([['https://heise.de/news/1', 'News from SpaceFlight']])),
    })!;
    expect([...result.hits]).toEqual(['b']);
  });
});
