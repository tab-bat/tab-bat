import { configure } from '@testing-library/svelte';

/**
 * `findBy…` and `waitFor` give up after one second by default. A busy machine (several runs at
 * once, coverage) can need longer for a page that is there at once otherwise. A text that never
 * comes still fails, only later, and before the time limit of the test itself.
 */
configure({ asyncUtilTimeout: 10_000 });
