/**
 * The tree is a virtual list: a row measured by its ResizeObserver moves the rows after it
 * and draws others, still inside the browser's round of observations, so that rows of the
 * same depth and the page around them change size there too. The browser delivers those in
 * the next frame, as the specification says, and fires "ResizeObserver loop completed with
 * undelivered notifications" as an error of the page, which Chrome lists on the extension's
 * error page. Nothing is lost by it.
 *
 * Waiting a frame with the measured height instead lets the page show the old gaps for that
 * frame: its height changes while the scrollbar is dragged, and the thumb leaves the pointer
 * (`tests/browser/virtual-scrollbar.test.mjs`). So the measuring stays as it is, and only
 * this one message is marked as handled, which keeps it out of the console; every other
 * error is reported as before.
 */
const RESIZE_LOOP =
  /^ResizeObserver loop (completed with undelivered notifications|limit exceeded)/;

/** Marks the browser's ResizeObserver loop message as handled on a page (its tree window). */
export function quietResizeLoop(target: Pick<Window, 'addEventListener'>): void {
  target.addEventListener('error', (event) => {
    if (typeof event.message === 'string' && RESIZE_LOOP.test(event.message)) {
      event.preventDefault();
    }
  });
}
