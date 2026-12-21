/** Only public deployment parameters are compiled into the SPA. Tokens live in memory. */
export type RemoteConfig = {
  endpoint: string;
  issuer: string;
  clientId: string;
};
export type RemoteSession = {
  endpoint: string;
  accessToken: string;
  expiresAt: number;
};

export function remoteConfiguration(env: Record<string, unknown>): RemoteConfig | undefined {
  const endpoint = env.VITE_SEGMENT_API;
  const issuer = env.VITE_SEGMENT_AUTH_DOMAIN;
  const clientId = env.VITE_SEGMENT_CLIENT_ID;
  if (typeof endpoint !== "string" || typeof issuer !== "string" ||
      typeof clientId !== "string" || !/^[a-zA-Z0-9]{8,64}$/.test(clientId)) return;
  try {
    const api = new URL(endpoint), auth = new URL(issuer);
    if (api.protocol !== "https:" || auth.protocol !== "https:" ||
      api.username || api.password || auth.username || auth.password ||
      api.search || api.hash || auth.search || auth.hash ||
      api.pathname !== "/segment" || auth.pathname !== "/") return;
    return { endpoint: api.href, issuer: auth.origin, clientId };
  } catch { return; }
}
// Research UI is served only on a dedicated local Vite instance until public
// hosted inference rights are confirmed. A production build cannot enable it.
export const remoteConfig = import.meta.env?.DEV
  ? remoteConfiguration(import.meta.env)
  : undefined;

const scope = "openid";
const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

/** Called before rendering the callback document, so the auth code never enters application state. */
export function completeRemoteCallback(): boolean {
  const params = new URLSearchParams(location.search);
  const state = params.get("state"), code = params.get("code");
  if (!window.opener || !state || !/^[\w-]{43}$/.test(state) ||
      (!code && !params.has("error"))) return false;
  window.opener.postMessage({ type: "access-twin-auth", state, code }, location.origin);
  history.replaceState(null, "", location.pathname);
  window.close();
  return true;
}

export async function authorizeRemote(config: RemoteConfig): Promise<RemoteSession> {
  const popup = window.open("about:blank", "_blank", "popup,width=520,height=720");
  if (!popup) throw Error("Allow the sign-in popup and try again.");
  const verifier = random(), state = random();
  const redirect = location.origin + "/";
  try {
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest(
      "SHA-256", new TextEncoder().encode(verifier),
    )));
    const code = await new Promise<string>((resolve, reject) => {
      const finish = (error?: Error, value?: string) => {
        clearTimeout(timeout);
        clearInterval(poll);
        window.removeEventListener("message", receive);
        if (error) reject(error);
        else resolve(value!);
      };
      const receive = (event: MessageEvent) => {
        if (event.origin !== location.origin || event.source !== popup ||
            event.data?.type !== "access-twin-auth" || event.data.state !== state) return;
        const code = event.data.code;
        if (typeof code !== "string" || code.length > 2048)
          finish(Error("Sign-in declined."));
        else finish(undefined, code);
      };
      const timeout = window.setTimeout(() => finish(Error("Sign-in timed out.")), 180000);
      const poll = window.setInterval(() => {
        if (popup.closed) finish(Error("Sign-in closed. Try again."));
      }, 1000);
      window.addEventListener("message", receive);
      const url = new URL("/oauth2/authorize", config.issuer);
      url.search = new URLSearchParams({
        response_type: "code",
        client_id: config.clientId,
        redirect_uri: redirect,
        scope, state,
        code_challenge: challenge,
        code_challenge_method: "S256",
      }).toString();
      popup.location.href = url.href;
    });
    const response = await fetch(new URL("/oauth2/token", config.issuer), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code", client_id: config.clientId,
        code, redirect_uri: redirect, code_verifier: verifier,
      }),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw Error("Sign-in could not be completed.");
    const token = await response.json();
    if (typeof token.access_token !== "string" || token.access_token.length > 8192 ||
        !Number.isFinite(token.expires_in) || token.expires_in < 1 ||
        token.token_type?.toLowerCase() !== "bearer") throw Error("Invalid sign-in response.");
    return { endpoint: config.endpoint, accessToken: token.access_token,
      expiresAt: Date.now() + token.expires_in * 1000 };
  } finally { popup.close(); }
}

export async function submitRemote(session: RemoteSession, body: Blob, signal: AbortSignal) {
  if (session.expiresAt <= Date.now()) throw Error("Cloud sign-in expired.");
  if (body.type !== "image/png" || body.size === 0 || body.size > 3 * 1024 * 1024)
    throw Error("Choose a PNG under 3 MB for remote extraction.");
  const response = await fetch(session.endpoint, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + session.accessToken,
      "Content-Type": "image/png",
    },
    body,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.any([signal, AbortSignal.timeout(29000)]),
  });
  if (!response.ok) {
    if (response.status === 429) throw Error("Cloud extraction limit reached.");
    if (response.status === 401 || response.status === 403) throw Error("Cloud sign-in required.");
    throw Error("Cloud extraction unavailable.");
  }
  return response;
}
