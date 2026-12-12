/**
 * Links from the settings to the help. The help is a dialog in the tree window; a
 * link in the settings asks for it through storage (`helpRequestSetting`) and brings the
 * tree window to the front, which opens the help at that part.
 */

/** The parts of the help, as their element ids (`help-<part>`) in Help.svelte. */
export const HELP_PARTS = [
  'states',
  'controls',
  'search',
  'quick-list',
  'private',
  'tab-by-tab',
  'groups',
  'notes',
  'lists',
  'copy',
  'safety',
  'bugs',
  'labs',
  'shortcuts',
] as const;
export type HelpPart = (typeof HELP_PARTS)[number];

/** The parts the help shows: Labs only while there are experiments, as in the settings. */
export function shownHelpParts(experiments: number): HelpPart[] {
  return HELP_PARTS.filter((part) => part !== 'labs' || experiments > 0);
}

/** The help part for a section of the settings, where there is one. */
export const HELP_FOR_SECTION: Record<string, HelpPart> = {
  clicking: 'controls',
  'new-tabs': 'controls',
  dock: 'controls',
  profile: 'controls',
  lists: 'lists',
  search: 'search',
  cleanup: 'states',
  private: 'private',
  'backups-local': 'safety',
  sync: 'lists',
  'forget-places': 'lists',
  'this-device': 'lists',
  'other-devices': 'lists',
  labs: 'labs',
};

/** A request to show the help at a part; `at` tells a new request from an old one. */
export interface HelpRequest {
  part: HelpPart;
  at: number;
}

export const helpRequestSetting = storage.defineItem<HelpRequest | null>('local:helpRequest', {
  fallback: null,
});

/** Whether a request is fresh enough to act on (not one left from yesterday). */
export function freshRequest(request: HelpRequest | null, now: number): request is HelpRequest {
  return request !== null && HELP_PARTS.includes(request.part) && now - request.at < 30_000;
}
