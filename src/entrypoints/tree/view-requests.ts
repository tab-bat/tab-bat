import { answeredWithDone, type FromViewMessage, type SentByView } from '@/lib/messages';
import type { NodeId } from '@/lib/tree/types';

/**
 * How old a request may be when the background sends its tree: an older one is not done any
 * more. The user has given up on it by then, or asked again, and what it meant (the latest
 * step to undo, a window to close) may have changed. A background that only starts again is
 * back well before.
 */
export const LATE_MS = 3000;

/** Requests that only look something up or bring something to the front. */
const CHANGES_NOTHING: ReadonlySet<FromViewMessage['type']> = new Set([
  'activate',
  'get-diagnostics',
  'list-backups',
  'reveal-active',
  'show-in-panel',
  'show-in-tree',
  'sync-now',
] as const);

/**
 * What a request becomes once it is late: what the user typed or pasted stays, as it would be
 * gone otherwise; a late paste opens nothing in the browser. Everything else goes (undefined),
 * so that a new kind of message goes as well. A batch stays only if all of it does.
 */
export function whenLate(message: SentByView): SentByView | undefined {
  switch (message.type) {
    case 'rename':
    case 'insert':
      return message;
    case 'paste': {
      const late = { ...message };
      delete late.open;
      return late;
    }
    case 'batch': {
      const parts = message.messages.map(whenLate);
      return parts.every((part) => part !== undefined)
        ? { ...message, messages: parts }
        : undefined;
    }
    default:
      return undefined;
  }
}

/** Whether a request not done is worth a word: the menu asks for the backups by itself. */
export const asked = (message: FromViewMessage) => message.type !== 'list-backups';

/**
 * What a view asks of the background: sent at once while the background's tree is here, kept
 * until it comes otherwise. A connection that ended before its tree came therefore never got a
 * request, and nothing is done twice. In this page's memory only.
 */
export class ViewRequests {
  private waiting: { message: SentByView; at: number }[] = [];
  /** Sent and not answered with `done` yet, in their order. */
  private sent: SentByView[] = [];
  /** Whether the background sent its tree over this connection. */
  private treeHere = false;

  /** Whether a request may go now; if not, `wait` keeps it. */
  get open(): boolean {
    return this.treeHere;
  }

  /** Whether a request still waits for the tree. */
  get holds(): boolean {
    return this.waiting.length > 0;
  }

  /** Whether what was asked under a token (`tab-to-target`) waits or is not answered yet. */
  asks(token: string): boolean {
    return [...this.waiting.map((w) => w.message), ...this.sent].some(
      (message) => message.type === 'tab-to-target' && message.token === token,
    );
  }

  /** Keeps a request until the tree comes. */
  wait(message: SentByView, now: number): void {
    this.waiting.push({ message, at: now });
  }

  /**
   * Whether a new note or separator still waits. It is not in the view yet: asked for again
   * before it is, as nothing happened, the same one is meant, not a second.
   */
  holdsNew(type: 'note' | 'separator'): boolean {
    return this.waiting.some((w) => w.message.type === 'insert' && w.message.node.type === type);
  }

  /**
   * The background sent its tree: what goes to it now, and how many requests do not any more
   * (`LATE_MS`, `whenLate`). A late delete of an entry that itself still waits (a new note
   * left empty) takes it back.
   */
  treeCame(now: number): { send: SentByView[]; dropped: number } {
    this.treeHere = true;
    let send: SentByView[] = [];
    let dropped = 0;
    for (const { message, at } of this.waiting.splice(0)) {
      const left = now - at > LATE_MS ? whenLate(message) : message;
      if (left) send.push(left);
      else if (message.type === 'delete' && isNew(send, message.nodeId)) {
        send = send.filter((other) => !isAbout(other, message.nodeId));
      } else if (asked(message)) dropped++;
    }
    return { send, dropped };
  }

  /** Goes to the background: only once it went, so that every `done` finds its request. */
  went(message: SentByView): void {
    if (answeredWithDone(message)) this.sent.push(message);
  }

  /** The background is through with the oldest; whether that was a change. */
  done(): boolean {
    const message = this.sent.shift();
    return message !== undefined && !CHANGES_NOTHING.has(message.type);
  }

  /** How many changes are not answered yet. */
  get changing(): number {
    return this.sent.filter((message) => !CHANGES_NOTHING.has(message.type)).length;
  }

  /** The connection ended. Whether a change was under way: done or not, nobody knows. */
  ended(): boolean {
    this.treeHere = false;
    return this.sent.splice(0).some((message) => !CHANGES_NOTHING.has(message.type));
  }
}

const isNew = (messages: readonly SentByView[], id: NodeId) =>
  messages.some((message) => message.type === 'insert' && message.node.id === id);

const isAbout = (message: SentByView, id: NodeId) =>
  (message.type === 'insert' && message.node.id === id) ||
  (message.type === 'rename' && message.nodeId === id);
