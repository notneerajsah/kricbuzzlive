import type { Request } from 'express';
import { config } from './config.js';
import { signOAuthState } from './auth.js';

export type OAuthProviderId = 'google' | 'facebook' | 'github';

export interface OAuthProviderInfo {
  id: OAuthProviderId;
  name: string;
  enabled: boolean;
  envKeys: [string, string];
}

export interface OAuthProfile {
  provider: OAuthProviderId;
  email: string;
  name: string;
  avatarUrl: string | null;
}

const PROVIDER_META: Record<OAuthProviderId, { name: string; envKeys: [string, string] }> = {
  google: { name: 'Google', envKeys: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] },
  facebook: { name: 'Facebook', envKeys: ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'] },
  github: { name: 'GitHub', envKeys: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'] },
};

export function isOAuthProvider(value: string): value is OAuthProviderId {
  return value === 'google' || value === 'facebook' || value === 'github';
}

export function isProviderEnabled(provider: OAuthProviderId): boolean {
  const creds = config.oauth[provider];
  return Boolean(creds.clientId && creds.clientSecret);
}

export function listOAuthProviders(): OAuthProviderInfo[] {
  return (['google', 'facebook', 'github'] as OAuthProviderId[]).map((id) => ({
    id,
    name: PROVIDER_META[id].name,
    enabled: isProviderEnabled(id),
    envKeys: PROVIDER_META[id].envKeys,
  }));
}

export function resolvePublicOrigin(req: Request): string {
  if (config.publicUrl) return config.publicUrl;
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto = Array.isArray(protoHeader)
    ? protoHeader[0]
    : typeof protoHeader === 'string'
      ? protoHeader.split(',')[0].trim()
      : req.protocol || 'http';
  const hostHeader = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${config.port}`;
  const host = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader.split(',')[0].trim();
  return `${proto}://${host}`;
}

export function buildOAuthRedirectUrl(provider: OAuthProviderId, req: Request): string {
  const creds = config.oauth[provider];
  const callbackUrl = `${resolvePublicOrigin(req)}/api/auth/oauth/${provider}/callback`;
  const state = signOAuthState(provider);

  if (provider === 'google') {
    const params = new URLSearchParams({
      client_id: creds.clientId,
      redirect_uri: callbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  if (provider === 'facebook') {
    const params = new URLSearchParams({
      client_id: creds.clientId,
      redirect_uri: callbackUrl,
      response_type: 'code',
      scope: 'email,public_profile',
      state,
    });
    return `https://www.facebook.com/v19.0/dialog/oauth?${params.toString()}`;
  }

  // github
  const params = new URLSearchParams({
    client_id: creds.clientId,
    redirect_uri: callbackUrl,
    scope: 'read:user user:email',
    state,
  });
  return `https://github.com/login/oauth/authorize?${params.toString()}`;
}

export async function exchangeOAuthCode(
  provider: OAuthProviderId,
  code: string,
  req: Request
): Promise<OAuthProfile> {
  const creds = config.oauth[provider];
  const callbackUrl = `${resolvePublicOrigin(req)}/api/auth/oauth/${provider}/callback`;

  if (provider === 'google') {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        redirect_uri: callbackUrl,
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenRes.ok) throw new Error('Google token exchange failed.');
    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) throw new Error('Google access token missing.');

    const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (!profileRes.ok) throw new Error('Failed to fetch Google user profile.');
    const profile = (await profileRes.json()) as {
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };
    if (!profile.email || profile.email_verified === false) {
      throw new Error('A verified Google email address is required.');
    }
    return {
      provider: 'google',
      email: profile.email,
      name: profile.name || profile.email.split('@')[0],
      avatarUrl: profile.picture || null,
    };
  }

  if (provider === 'facebook') {
    const params = new URLSearchParams({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      redirect_uri: callbackUrl,
      code,
    });
    const tokenRes = await fetch(`https://graph.facebook.com/v19.0/oauth/access_token?${params.toString()}`);
    if (!tokenRes.ok) throw new Error('Facebook token exchange failed.');
    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) throw new Error('Facebook access token missing.');

    const profileRes = await fetch(
      `https://graph.facebook.com/v19.0/me?fields=id,name,email,picture.type(normal)&access_token=${encodeURIComponent(
        tokenData.access_token
      )}`
    );
    if (!profileRes.ok) throw new Error('Failed to fetch Facebook user profile.');
    const profile = (await profileRes.json()) as {
      email?: string;
      name?: string;
      picture?: { data?: { url?: string } };
    };
    if (!profile.email) {
      throw new Error('Facebook did not share an email address. Please grant email permission.');
    }
    return {
      provider: 'facebook',
      email: profile.email,
      name: profile.name || profile.email.split('@')[0],
      avatarUrl: profile.picture?.data?.url || null,
    };
  }

  // github
  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      code,
      redirect_uri: callbackUrl,
    }),
  });
  if (!tokenRes.ok) throw new Error('GitHub token exchange failed.');
  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) throw new Error('GitHub access token missing.');

  const ghHeaders = {
    Authorization: `Bearer ${tokenData.access_token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Krikbuzz-Live',
  };
  const profileRes = await fetch('https://api.github.com/user', { headers: ghHeaders });
  if (!profileRes.ok) throw new Error('Failed to fetch GitHub profile.');
  const profile = (await profileRes.json()) as {
    email?: string | null;
    name?: string | null;
    login?: string;
    avatar_url?: string | null;
  };

  let email = profile.email || '';
  if (!email) {
    const emailRes = await fetch('https://api.github.com/user/emails', { headers: ghHeaders });
    if (emailRes.ok) {
      const emails = (await emailRes.json()) as Array<{ email: string; primary: boolean; verified: boolean }>;
      const chosen = emails.find((e) => e.primary && e.verified) || emails.find((e) => e.verified);
      email = chosen?.email || '';
    }
  }
  if (!email) throw new Error('A verified GitHub email address is required.');

  return {
    provider: 'github',
    email,
    name: profile.name || profile.login || email.split('@')[0],
    avatarUrl: profile.avatar_url || null,
  };
}
