import { describe, expect, it } from 'vitest';
import { placeMenu } from './menu-place';

const view = { viewWidth: 800, viewHeight: 600 };

describe('placeMenu', () => {
  it('opens to the right of and below the point when it fits there', () => {
    expect(placeMenu({ x: 100, y: 50, width: 200, height: 300, ...view })).toEqual({
      left: 100,
      top: 50,
    });
  });

  it('flips to the left of the point when the right has no room', () => {
    expect(placeMenu({ x: 700, y: 50, width: 200, height: 300, ...view })).toEqual({
      left: 500,
      top: 50,
    });
  });

  it('flips above the point when below has no room', () => {
    expect(placeMenu({ x: 100, y: 500, width: 200, height: 300, ...view })).toEqual({
      left: 100,
      top: 200,
    });
  });

  it('fits exactly up to the margin on either side', () => {
    expect(placeMenu({ x: 596, y: 0, width: 200, height: 596, ...view })).toEqual({
      left: 596,
      top: 4,
    });
    expect(placeMenu({ x: 204, y: 304, width: 200, height: 300, ...view, viewWidth: 300 })).toEqual(
      { left: 4, top: 4 },
    );
  });

  // The side panel: a menu wider than the room on both sides of the point.
  it('kept inside the window when neither side has room', () => {
    expect(
      placeMenu({ x: 300, y: 50, width: 312, height: 160, viewWidth: 320, viewHeight: 600 }),
    ).toEqual({ left: 4, top: 50 });
    expect(
      placeMenu({ x: 20, y: 50, width: 250, height: 160, viewWidth: 320, viewHeight: 600 }),
    ).toEqual({ left: 20, top: 50 });
    expect(
      placeMenu({ x: 200, y: 50, width: 250, height: 160, viewWidth: 320, viewHeight: 600 }),
    ).toEqual({ left: 66, top: 50 });
  });

  it('a menu larger than the window keeps its start in view', () => {
    expect(
      placeMenu({ x: 100, y: 100, width: 400, height: 900, viewWidth: 320, viewHeight: 600 }),
    ).toEqual({ left: 4, top: 4 });
  });

  it('a point outside the window still places the menu inside it', () => {
    expect(placeMenu({ x: -50, y: -20, width: 200, height: 100, ...view })).toEqual({
      left: 4,
      top: 4,
    });
    expect(placeMenu({ x: 900, y: 700, width: 200, height: 100, ...view })).toEqual({
      left: 596,
      top: 496,
    });
  });

  it('takes another margin', () => {
    expect(placeMenu({ x: 0, y: 0, width: 100, height: 100, ...view, margin: 10 })).toEqual({
      left: 10,
      top: 10,
    });
  });
});
