import { afterEach, describe, expect, it, vi } from "vitest";
import { remoteConfiguration, submitRemote } from "./remote";

const env = {
  VITE_SEGMENT_API: "https://example.execute-api.us-east-1.amazonaws.com/segment",
  VITE_SEGMENT_AUTH_DOMAIN: "https://example.auth.us-east-1.amazoncognito.com",
  VITE_SEGMENT_CLIENT_ID: "publicclientid123",
};
const session = {
  endpoint: env.VITE_SEGMENT_API,
  accessToken: "test-token",
  expiresAt: Date.now() + 100000,
};
const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });

afterEach(() => vi.unstubAllGlobals());

describe("private remote extraction", () => {
  it("requires HTTPS and a configured public client", () => {
    expect(remoteConfiguration(env)).toEqual({
      endpoint: env.VITE_SEGMENT_API,
      issuer: env.VITE_SEGMENT_AUTH_DOMAIN,
      clientId: env.VITE_SEGMENT_CLIENT_ID,
    });
    expect(remoteConfiguration({})).toBeUndefined();
    expect(remoteConfiguration({ ...env, VITE_SEGMENT_API: "http://example.com/segment" })).toBeUndefined();
    expect(remoteConfiguration({ ...env, VITE_SEGMENT_API: "https://example.com/other" })).toBeUndefined();
  });

  it("uses one authorized private request and an abortable execution budget", async () => {
    const request = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", request);
    const controller = new AbortController();
    expect((await submitRemote(session, png, controller.signal)).status).toBe(200);
    expect(request).toHaveBeenCalledOnce();
    const [url, options] = request.mock.calls[0];
    expect(url).toBe(session.endpoint);
    expect(options).toMatchObject({
      method: "POST", headers: { Authorization: "Bearer test-token", "Content-Type": "image/png" },
      body: png, cache: "no-store", credentials: "omit", redirect: "error",
      referrerPolicy: "no-referrer",
    });
    controller.abort();
    expect(options.signal.aborted).toBe(true);
  });

  it("rejects invalid uploads and expired sessions before any network call", async () => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    const signal = new AbortController().signal;
    await expect(submitRemote(session, new Blob(["bad"]), signal)).rejects.toThrow(/PNG/);
    await expect(submitRemote(session, new Blob([new Uint8Array(3 * 1024 * 1024 + 1)], { type: "image/png" }), signal)).rejects.toThrow(/PNG/);
    await expect(submitRemote({ ...session, expiresAt: 0 }, png, signal)).rejects.toThrow(/expired/);
    expect(request).not.toHaveBeenCalled();
  });

  it("reports rate and authentication failures without retrying or leaking payloads", async () => {
    const request = vi.fn().mockResolvedValueOnce(new Response("private", { status: 429 }))
      .mockResolvedValueOnce(new Response("private", { status: 401 }));
    vi.stubGlobal("fetch", request);
    const signal = new AbortController().signal;
    await expect(submitRemote(session, png, signal)).rejects.toThrow(/limit/);
    await expect(submitRemote(session, png, signal)).rejects.toThrow(/sign-in/);
    expect(request).toHaveBeenCalledTimes(2);
  });
});
