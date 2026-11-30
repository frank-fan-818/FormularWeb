import packageInfo from '../package.json' with { type: 'json' };

const JOLPICA_ORIGIN = 'https://api.jolpi.ca';
export const JOLPICA_USER_AGENT = `FormularOneWeb/${packageInfo.version} (+https://github.com/frank-fan-818/FormularWeb)`;

export function fetchJolpica(url, options, fetchImpl = fetch) {
  const endpoint = new URL(url);
  if (endpoint.origin !== JOLPICA_ORIGIN || endpoint.username || endpoint.password) {
    throw new Error('Expected a Jolpica HTTPS endpoint');
  }
  const headers = new Headers(options?.headers);
  headers.set('User-Agent', JOLPICA_USER_AGENT);
  return fetchImpl(endpoint, { ...options, headers });
}
