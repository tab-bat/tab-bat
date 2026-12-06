import { describe, expect, it } from 'vitest';
import { quietResizeLoop } from './resize-loop';

const fire = (target: EventTarget, message: string) => {
  const event = new ErrorEvent('error', { message, cancelable: true });
  target.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('the ResizeObserver loop message', () => {
  it('is marked as handled, and no other error is', () => {
    const target = new EventTarget() as EventTarget & Pick<Window, 'addEventListener'>;
    quietResizeLoop(target);
    expect(fire(target, 'ResizeObserver loop completed with undelivered notifications.')).toBe(
      true,
    );
    expect(fire(target, 'ResizeObserver loop limit exceeded')).toBe(true);
    expect(fire(target, 'Uncaught TypeError: x is undefined')).toBe(false);
    expect(fire(target, 'An error about the ResizeObserver loop completed')).toBe(false);
  });
});
