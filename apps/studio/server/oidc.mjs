import { createHash, randomBytes } from "node:crypto";
import { requireOidcConfiguration } from "./config.mjs";

const base64url = buffer => buffer.toString("base64url");

export class OidcClient {
  constructor(config, fetchImpl = globalThis.fetch) {
    requireOidcConfiguration(config);
    this.config = config.oidc;
    this.fetchImpl = fetchImpl;
    this.metadataPromise = undefined;
  }

  async metadata() {
    if (!this.metadataPromise) {
      this.metadataPromise = this.fetchImpl(
        `${this.config.issuer.replace(/\/$/, "")}/.well-known/openid-configuration`,
      ).then(async response => {
        if (!response.ok) {
          throw new Error(`OIDC discovery failed (${response.status})`);
        }
        return response.json();
      });
    }
    return this.metadataPromise;
  }

  async beginAuthorization(returnTo = "/") {
    const metadata = await this.metadata();
    const state = base64url(randomBytes(24));
    const nonce = base64url(randomBytes(24));
    const verifier = base64url(randomBytes(48));
    const challenge = base64url(createHash("sha256").update(verifier).digest());
    const url = new URL(metadata.authorization_endpoint);
    url.search = new URLSearchParams({
      client_id: this.config.clientId,
      redirect_uri: this.config.redirectUri,
      response_type: "code",
      scope: this.config.scopes,
      state,
      nonce,
      code_challenge: challenge,
      code_challenge_method: "S256",
    }).toString();
    return {
      url: url.toString(),
      state,
      nonce,
      verifier,
      returnTo: returnTo.startsWith("/") ? returnTo : "/",
    };
  }

  async exchange(code, verifier) {
    const metadata = await this.metadata();
    const parameters = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: this.config.clientId,
      redirect_uri: this.config.redirectUri,
      code,
      code_verifier: verifier,
    });
    if (this.config.clientSecret) {
      parameters.set("client_secret", this.config.clientSecret);
    }
    const response = await this.fetchImpl(metadata.token_endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: parameters.toString(),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`OIDC token exchange failed (${response.status})${detail ? `: ${detail.slice(0, 300)}` : ""}`);
    }
    return response.json();
  }

  async profile(accessToken) {
    const metadata = await this.metadata();
    const response = await this.fetchImpl(metadata.userinfo_endpoint, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`OIDC user profile failed (${response.status})${detail ? `: ${detail.slice(0, 300)}` : ""}`);
    }
    return response.json();
  }

  async endSessionUrl(idToken, postLogoutRedirectUri) {
    const metadata = await this.metadata();
    if (!metadata.end_session_endpoint) {
      return postLogoutRedirectUri;
    }
    const url = new URL(metadata.end_session_endpoint);
    if (idToken) {
      url.searchParams.set("id_token_hint", idToken);
    }
    url.searchParams.set("post_logout_redirect_uri", postLogoutRedirectUri);
    return url.toString();
  }
}
