import { describe, expect, it } from 'vitest';
import { dockWidth, fitInto, isVisibleOn, placeForNew, placeForOpening } from './screen';

const screens = [
  { left: 0, top: 0, width: 1920, height: 1040 },
  { left: 1920, top: 0, width: 2560, height: 1400 },
];

describe('isVisibleOn', () => {
  it('accepts windows on any screen', () => {
    expect(isVisibleOn({ left: 100, top: 100, width: 800, height: 600 }, screens)).toBe(true);
    expect(isVisibleOn({ left: 2500, top: 200, width: 800, height: 600 }, screens)).toBe(true);
  });

  it('accepts windows that hang over an edge but are mostly visible', () => {
    expect(isVisibleOn({ left: -8, top: -8, width: 1936, height: 1056 }, screens)).toBe(true);
  });

  it('rejects windows on a screen that is gone', () => {
    expect(isVisibleOn({ left: 5000, top: 100, width: 800, height: 600 }, screens)).toBe(false);
    expect(isVisibleOn({ left: -216, top: 2560, width: 1440, height: 900 }, screens)).toBe(false);
  });

  it('rejects windows with only a sliver on screen', () => {
    expect(isVisibleOn({ left: 1880, top: 1000, width: 800, height: 600 }, [screens[0]!])).toBe(
      false,
    );
  });
});

describe('placeForOpening', () => {
  const left = { left: 100, top: 100, width: 800, height: 600 };

  it('reopens normal windows where they were, if that is on a screen', () => {
    expect(placeForOpening({ bounds: left, state: 'normal' }, screens)).toEqual(left);
    expect(
      placeForOpening({ bounds: { ...left, left: 9000 }, state: 'normal' }, screens),
    ).toBeUndefined();
  });

  it('opens a maximized window on the screen it was maximized on', () => {
    // Maximized on the right screen, but its normal position is on the left one.
    const placed = placeForOpening(
      {
        bounds: left,
        maximizedBounds: { left: 1912, top: -8, width: 2576, height: 1416 },
        state: 'maximized',
      },
      screens,
    );
    expect(placed).toEqual({ left: 1920 + 880, top: 400, width: 800, height: 600 });
  });

  it('keeps the normal position if it is on the screen the window was maximized on', () => {
    const right = { left: 2000, top: 100, width: 800, height: 600 };
    expect(
      placeForOpening(
        {
          bounds: right,
          maximizedBounds: { left: 1912, top: -8, width: 2576, height: 1416 },
          state: 'maximized',
        },
        screens,
      ),
    ).toEqual(right);
  });

  it('fits windows larger than the target screen', () => {
    const placed = placeForOpening(
      {
        bounds: { left: 1920, top: 0, width: 2560, height: 1400 },
        maximizedBounds: { left: -8, top: -8, width: 1936, height: 1056 },
        state: 'maximized',
      },
      screens,
    );
    expect(placed).toEqual({ left: 0, top: 0, width: 1920, height: 1040 });
  });
});

describe('dockWidth', () => {
  const area = { left: 0, top: 0, width: 2560, height: 1392 };

  it('keeps the width set for a screen of this size', () => {
    expect(dockWidth(area, { '2560x1392': 460 })).toBe(460);
  });

  it('scales the width of the closest screen size for a new one', () => {
    expect(dockWidth(area, { '1920x1040': 350, '3840x2100': 700 })).toBe(467);
  });

  it('starts at about a fifth of the screen, within limits', () => {
    expect(dockWidth(area, {})).toBe(512);
    expect(dockWidth({ ...area, width: 1000 }, {})).toBe(320);
  });
});

describe('placeForNew', () => {
  const left = { left: 0, top: 0, width: 1920, height: 1040 };
  const right = { left: 1920, top: 0, width: 2560, height: 1400 };
  const tree = { left: 1920, top: 0, width: 400, height: 1400 };

  it('puts a window from another screen beside Tab-Bat, at its size', () => {
    expect(placeForNew({ left: 100, top: 50, width: 1600, height: 900 }, right, tree)).toEqual({
      left: 2320 + 280,
      top: 250,
      width: 1600,
      height: 900,
    });
  });

  it('shifts it a little from the last window when that is on the same screen', () => {
    expect(placeForNew({ left: 2400, top: 100, width: 1600, height: 900 }, right, tree)).toEqual({
      left: 2424,
      top: 124,
      width: 1600,
      height: 900,
    });
  });

  it('starts at the corner again when the shifted window would stick out', () => {
    expect(placeForNew({ left: 2900, top: 480, width: 1600, height: 900 }, right, tree)).toEqual({
      left: 1920,
      top: 0,
      width: 1600,
      height: 900,
    });
  });

  it('fits a window from a larger screen onto a smaller one', () => {
    const big = { left: 1920, top: 0, width: 2560, height: 1400 };
    const placed = placeForNew(big, left, { left: 1500, top: 0, width: 420, height: 1040 });
    expect(placed.width).toBe(1920);
    expect(placed.height).toBe(1040);
    expect(placed.left).toBe(0);
  });

  it('uses the room left of Tab-Bat when there is more of it', () => {
    const placed = placeForNew({ left: 0, top: 0, width: 1200, height: 800 }, right, {
      left: 4080,
      top: 0,
      width: 400,
      height: 1400,
    });
    expect(placed.left).toBe(1920 + Math.round((2160 - 1200) / 2));
  });

  it('takes a share of the screen when there is no last window', () => {
    const placed = placeForNew(undefined, right, tree);
    expect(placed.width).toBe(Math.round(2560 * 0.7));
    expect(placed.height).toBe(Math.round(1400 * 0.8));
  });
});

describe('fitInto', () => {
  const area = { left: 1920, top: 0, width: 2560, height: 1400 };
  it('leaves a window alone that fits', () => {
    expect(fitInto({ left: 2000, top: 100, width: 1200, height: 800 }, area)).toBeUndefined();
  });
  it('moves a window back that sticks out', () => {
    expect(fitInto({ left: 3800, top: 900, width: 1200, height: 800 }, area)).toEqual({
      left: 3280,
      top: 600,
      width: 1200,
      height: 800,
    });
  });
  it('shrinks a window larger than the screen', () => {
    expect(fitInto({ left: 1900, top: -10, width: 3000, height: 1600 }, area)).toEqual(area);
  });
});
