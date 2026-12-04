// The imprint's personal data is not in the repository. It comes from environment variables
// at build time: a local .env file, or the secrets of the GitHub environment, which the deploy
// workflow passes to the Docker build as build secrets. See README.md, "Legal notice".
export interface Imprint {
  name: string;
  street: string;
  city: string;
  email: string;
}

function read(name: string): string {
  return (process.env[name] ?? import.meta.env[name] ?? '').trim();
}

export function getImprint(): Imprint | null {
  const imprint: Imprint = {
    name: read('IMPRINT_NAME'),
    street: read('IMPRINT_STREET'),
    city: read('IMPRINT_CITY'),
    email: read('IMPRINT_EMAIL'),
  };
  const missing = Object.entries(imprint)
    .filter(([, value]) => value === '')
    .map(([key]) => key);
  if (missing.length === 0) return imprint;
  if (read('REQUIRE_IMPRINT') === 'true') {
    throw new Error(
      `REQUIRE_IMPRINT is set, but the imprint is incomplete (missing: ${missing.join(', ')}).`,
    );
  }
  return null;
}
