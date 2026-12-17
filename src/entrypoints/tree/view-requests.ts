import { answeredWithDone, type FromViewMessage } from '@/lib/messages';

/**
 * What a view asked of the background and has no word about yet (`done`), in the order asked:
 * so that a change made while the background is away is neither lost without a word nor made
 * twice. In this page's memory only.
 *
 * The background takes a view's messages after it sent that view its tree. A connection that
 * ended before the tree came has therefore done nothing: what went over it goes over the next
 * one again. One that ended afterwards may have done it or not: that is said, not repeated.
 */
export class ViewRequests {
  private waiting: FromViewMessage[] = [];
  /** Whether the background sent its tree over this connection. */
  private answered = false;

  /** Asked now, over the connection there is or, without one, over the next. */
  add(message: FromViewMessage): void {
    if (answeredWithDone(message)) this.waiting.push(message);
  }

  /** A connection begins: what goes over it first. */
  connected(): readonly FromViewMessage[] {
    this.answered = false;
    return [...this.waiting];
  }

  /** The background sent its tree: it works. */
  treeCame(): void {
    this.answered = true;
  }

  /** The background is through with the oldest. */
  done(): void {
    this.waiting.shift();
  }

  /** The connection ended. How many requests it leaves open: done or not, nobody knows. */
  ended(): number {
    if (!this.answered) return 0;
    this.answered = false;
    return this.waiting.splice(0).length;
  }
}
