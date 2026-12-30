/**
 * One way to ask, instead of the browser's `confirm()` and `prompt()`: the action is
 * named on its button, cancel stands left of it, something that destroys is red and the
 * focus starts on cancel. `AskDialog.svelte` shows it; each page has one.
 */
export interface Question {
  title: string;
  text?: string;
  /** The button that does it, as a verb ("Delete list"). */
  action: string;
  /** Destroys something: red, and cancel has the focus. */
  danger?: boolean;
  /** Asks for a text (instead of `prompt()`), with this value to start from. */
  value?: string;
  /** The label of the text field. */
  label?: string;
  /** Muted lines below the text, such as two addresses to compare. */
  details?: string[];
  /** Destroys nothing, but cancel has the focus: a key still held must not answer it. */
  careful?: boolean;
  /** A milder way out, a second button between cancel and the action. */
  alternative?: string;
  /** What is asked about, named above the text (a link from the browser's menu). */
  subject?: string;
}

interface Pending extends Question {
  answer: (value: string | boolean | undefined) => void;
}

export const asking = $state<{ current: Pending | undefined }>({ current: undefined });

/** Asks a yes-or-no question; true if the action was chosen. */
export function confirmAction(question: Omit<Question, 'value' | 'label'>): Promise<boolean> {
  return ask(question).then((answer) => answer === true);
}

/** Asks with a milder way out: which button was chosen, undefined if cancelled. */
export function chooseAction(
  question: Omit<Question, 'value' | 'label'> & { alternative: string },
): Promise<'action' | 'alternative' | undefined> {
  return ask(question).then((answer) =>
    answer === true ? 'action' : answer === 'alternative' ? 'alternative' : undefined,
  );
}

/** Asks for a text; undefined if cancelled. */
export function askText(question: Question & { value: string }): Promise<string | undefined> {
  return ask(question).then((answer) => (typeof answer === 'string' ? answer : undefined));
}

function ask(question: Question): Promise<string | boolean | undefined> {
  // A question still open is answered with "no" first.
  asking.current?.answer(undefined);
  return new Promise((resolve) => {
    asking.current = {
      ...question,
      answer: (value) => {
        asking.current = undefined;
        resolve(value);
      },
    };
  });
}
