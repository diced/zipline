import { useSettingsStore } from './store/settings';

// the server's CORE_DEFAULT_DOMAIN, set when the dashboard loads its config
let serverDefaultDomain: string | null = null;

export function setServerDefaultDomain(domain: string | null | undefined) {
  serverDefaultDomain = (domain ?? '').trim() || null;
}

// matches the order the upload API uses: the user's domain, then the server's default domain,
// then the host the dashboard is being accessed from
export function getDomain(path: string): string {
  const {
    settings: { domain },
  } = useSettingsStore.getState();

  const { protocol, host } = window.location;
  const userDomain = (domain ?? '').trim();

  return `${protocol}//${userDomain || serverDefaultDomain || host}${path}`;
}
