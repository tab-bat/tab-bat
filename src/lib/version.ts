/**
 * The version as people see it. A local build for the everyday browser (`npm run install:chrome`,
 * `install:firefox-dev`) made from any branch other than `main` is a test build of work in progress:
 * it shows "1.1.0-dev (3f2a9c1)", so that it is never mistaken for the version in the stores.
 * The build reads the branch and commit from git and passes the commit on as `TB_DEV_BUILD`.
 */

/** The commit a local build names, or undefined when it is built from `main` or not locally. */
export function devBuildOf(
  mode: string,
  branch: string | undefined,
  commit: string | undefined,
): string | undefined {
  if (mode !== 'everyday' || !commit || branch === 'main') return undefined;
  return commit;
}

/** "1.1.0", or "1.1.0-dev (3f2a9c1)" for a test build. */
export function shownVersion(version: string, devBuild: string | undefined): string {
  return devBuild ? `${version}-dev (${devBuild})` : version;
}

/** Whether this is a test build ("1.1.0-dev …"): the developer menu shows by itself there. */
export function isDevBuild(): boolean {
  const devBuild: unknown = import.meta.env.TB_DEV_BUILD;
  return typeof devBuild === 'string' && devBuild !== '';
}

/** The version of this build as people see it. */
export function appVersion(): string {
  const devBuild: unknown = import.meta.env.TB_DEV_BUILD;
  return shownVersion(
    browser.runtime.getManifest().version,
    typeof devBuild === 'string' ? devBuild : undefined,
  );
}
