export const JOLPICA_USER_AGENT: string;
export function fetchJolpica(url: string | URL, options?: RequestInit, fetchImpl?: typeof fetch): Promise<Response>;
