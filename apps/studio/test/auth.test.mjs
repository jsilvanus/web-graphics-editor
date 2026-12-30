import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { buildApp } from "../server/app.mjs";
import { readConfig } from "../server/config.mjs";
import { OidcClient } from "../server/oidc.mjs";
import { SessionStore } from "../server/session.mjs";

const baseConfig = readConfig({
  NODE_ENV: "test",
  STUDIO_OIDC_ISSUER: "https://identity.example.test",
  STUDIO_OIDC_CLIENT_ID: "studio-client",
  STUDIO_OIDC_CLIENT_SECRET: "client-secret",
  STUDIO_OIDC_REDIRECT_URI: "http://studio.test/auth/callback",
  STUDIO_PUBLIC_URL: "http://studio.test",
});

test("OIDC authorization-code flow uses PKCE and exposes a token bridge", async t => {
  let tokenRequest;
  const fetchMock = async (url, init = {}) => {
    const target = new URL(url);
    if (target.pathname.endsWith("/.well-known/openid-configuration")) {
      return Response.json({
        authorization_endpoint: "https://identity.example.test/authorize",
        token_endpoint: "https://identity.example.test/token",
        userinfo_endpoint: "https://identity.example.test/userinfo",
        end_session_endpoint: "https://identity.example.test/logout",
      });
    }
    if (target.pathname === "/token") {
      tokenRequest = new URLSearchParams(init.body);
      return Response.json({
        access_token: "service-access-token",
        id_token: "oidc-id-token",
        token_type: "Bearer",
        expires_in: 3600,
      });
    }
    if (target.pathname === "/userinfo") {
      assert.equal(init.headers.authorization, "Bearer service-access-token");
      return Response.json({
        sub: "staff-42",
        name: "Aino Staff",
        email: "aino@example.test",
      });
    }
    throw new Error(`Unexpected request to ${url}`);
  };

  const sessionStore = new SessionStore();
  const app = buildApp({
    config: baseConfig,
    sessionStore,
    oidcClient: new OidcClient(baseConfig, fetchMock),
  });
  t.after(() => app.close());

  const login = await app.inject({ method: "GET", url: "/auth/login?returnTo=/projects" });
  assert.equal(login.statusCode, 302);
  const authorizationUrl = new URL(login.headers.location);
  assert.equal(authorizationUrl.searchParams.get("code_challenge_method"), "S256");
  const challenge = authorizationUrl.searchParams.get("code_challenge");
  const state = authorizationUrl.searchParams.get("state");
  const pendingCookie = login.headers["set-cookie"].split(";", 1)[0];

  const callback = await app.inject({
    method: "GET",
    url: `/auth/callback?code=code-123&state=${state}`,
    headers: { cookie: pendingCookie },
  });
  assert.equal(callback.statusCode, 302);
  assert.equal(callback.headers.location, "http://studio.test/projects");
  assert.equal(tokenRequest.get("grant_type"), "authorization_code");
  assert.equal(tokenRequest.get("client_secret"), "client-secret");
  const verifier = tokenRequest.get("code_verifier");
  assert.equal(createHash("sha256").update(verifier).digest("base64url"), challenge);

  const sessionCookie = callback.headers["set-cookie"].split(";", 1)[0];
  const me = await app.inject({
    method: "GET",
    url: "/api/me",
    headers: { cookie: sessionCookie },
  });
  assert.equal(me.statusCode, 200);
  assert.deepEqual(me.json().user, {
    id: "staff-42",
    name: "Aino Staff",
    email: "aino@example.test",
  });
  assert.equal(me.json().tokenBridge.accessToken, "service-access-token");

  const logout = await app.inject({
    method: "POST",
    url: "/auth/logout",
    headers: { cookie: sessionCookie },
  });
  assert.equal(logout.statusCode, 200);
  assert.match(logout.json().redirectTo, /identity\.example\.test\/logout/);
  assert.match(logout.headers["set-cookie"], /Max-Age=0/);
  assert.deepEqual((await app.inject({ url: "/api/me", headers: { cookie: sessionCookie } })).json(), {
    user: null,
  });
});

test("health works without authentication and an unconfigured OIDC provider is explicit", async t => {
  const config = readConfig({ STUDIO_PUBLIC_URL: "http://studio.test" });
  const app = buildApp({
    config,
    sessionStore: new SessionStore(),
  });
  t.after(() => app.close());

  assert.deepEqual((await app.inject("/health")).json(), { ok: true });
  assert.equal((await app.inject("/auth/login")).statusCode, 503);
  assert.deepEqual((await app.inject("/api/me")).json(), { user: null });
});

test("callback rejects forged OIDC state", async t => {
  const config = baseConfig;
  const app = buildApp({
    config,
    sessionStore: new SessionStore(),
    oidcClient: new OidcClient(config, async () =>
      Response.json({
        authorization_endpoint: "https://identity.example.test/authorize",
        token_endpoint: "https://identity.example.test/token",
        userinfo_endpoint: "https://identity.example.test/userinfo",
      }),
    ),
  });
  t.after(() => app.close());

  const login = await app.inject("/auth/login");
  const pendingCookie = login.headers["set-cookie"].split(";", 1)[0];
  const callback = await app.inject({
    url: "/auth/callback?code=code&state=forged",
    headers: { cookie: pendingCookie },
  });
  assert.equal(callback.statusCode, 400);
});

test("sessions stop authenticating after token or local expiry", async () => {
  const localStore = new SessionStore({ maxSessionAgeMs: 1 });
  const local = localStore.createSession({ user: { id: "local" } });
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(localStore.get(local), undefined);

  const tokenStore = new SessionStore();
  const token = tokenStore.createSession({
    user: { id: "token" },
    tokens: { accessToken: "expired", expiresAt: Date.now() - 1 },
  });
  assert.equal(tokenStore.get(token), undefined);
});

test("OIDC callback falls back to id_token claims when userinfo rejects resource-scoped token", async t => {
  const idClaims = { sub: "staff-99", name: "Juha Silvanus", email: "juha@example.test" };
  const idToken = [
    Buffer.from(JSON.stringify({ alg: "RS256" })).toString("base64url"),
    Buffer.from(JSON.stringify(idClaims)).toString("base64url"),
    "sig",
  ].join(".");

  const fetchMock = async input => {
    const target = new URL(String(input));
    if (target.pathname === "/.well-known/openid-configuration") {
      return Response.json({
        authorization_endpoint: "https://identity.example.test/authorize",
        token_endpoint: "https://identity.example.test/token",
        userinfo_endpoint: "https://identity.example.test/userinfo",
      });
    }
    if (target.pathname === "/token") {
      return Response.json({
        access_token: "resource-jwt-token",
        id_token: idToken,
        token_type: "Bearer",
        expires_in: 300,
      });
    }
    if (target.pathname === "/userinfo") {
      return Response.json(
        { error: "invalid_token", error_description: "invalid token provided" },
        { status: 401 },
      );
    }
    throw new Error(`Unexpected fetch ${target}`);
  };

  const app = buildApp({
    config: baseConfig,
    sessionStore: new SessionStore(),
    oidcClient: new OidcClient(baseConfig, fetchMock),
  });
  t.after(() => app.close());

  const login = await app.inject({ method: "GET", url: "/auth/login?returnTo=/" });
  assert.equal(login.statusCode, 302);
  const pendingCookie = login.headers["set-cookie"].split(";")[0];
  const state = new URL(login.headers.location).searchParams.get("state");

  const callback = await app.inject({
    method: "GET",
    url: `/auth/callback?code=code-123&state=${state}`,
    headers: { cookie: pendingCookie },
  });
  assert.equal(callback.statusCode, 302);
  const sessionCookie = callback.headers["set-cookie"].split(";")[0];

  const me = await app.inject({
    method: "GET",
    url: "/api/me",
    headers: { cookie: sessionCookie },
  });
  assert.equal(me.statusCode, 200);
  assert.equal(me.json().user.email, "juha@example.test");
});

test("OIDC callback does not double-prepend basePath when returnTo includes basePath", async t => {
  const subPathConfig = readConfig({
    NODE_ENV: "test",
    STUDIO_BASE_PATH: "/wegra",
    STUDIO_OIDC_ISSUER: "https://identity.example.test",
    STUDIO_OIDC_CLIENT_ID: "wegra",
    STUDIO_OIDC_REDIRECT_URI: "https://studio.test/wegra/auth/callback",
    STUDIO_PUBLIC_URL: "https://studio.test/wegra",
  });
  const fetchMock = async input => {
    const target = new URL(String(input));
    if (target.pathname === "/.well-known/openid-configuration") {
      return Response.json({
        authorization_endpoint: "https://identity.example.test/authorize",
        token_endpoint: "https://identity.example.test/token",
        userinfo_endpoint: "https://identity.example.test/userinfo",
      });
    }
    if (target.pathname === "/token") {
      return Response.json({ access_token: "tok", token_type: "Bearer", expires_in: 300 });
    }
    if (target.pathname === "/userinfo") {
      return Response.json({ sub: "staff-1", name: "Staff", email: "staff@example.test" });
    }
    throw new Error(`Unexpected fetch ${target}`);
  };
  const app = buildApp({
    config: subPathConfig,
    sessionStore: new SessionStore(),
    oidcClient: new OidcClient(subPathConfig, fetchMock),
  });
  t.after(() => app.close());

  const login = await app.inject({ method: "GET", url: "/auth/login?returnTo=/wegra/" });
  const pendingCookie = login.headers["set-cookie"].split(";")[0];
  const state = new URL(login.headers.location).searchParams.get("state");

  const callback = await app.inject({
    method: "GET",
    url: `/auth/callback?code=code-1&state=${state}`,
    headers: { cookie: pendingCookie },
  });
  assert.equal(callback.statusCode, 302);
  assert.equal(callback.headers.location, "https://studio.test/wegra/");
});
