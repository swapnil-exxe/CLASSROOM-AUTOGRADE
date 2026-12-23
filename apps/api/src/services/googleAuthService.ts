import { google, Auth } from 'googleapis';
import { ConnectionHealth, GoogleAccountRole, GoogleServiceRole } from '@autograde/shared';
import mongoose from 'mongoose';
import { env } from '../config/env';
import { GoogleConnectionModel, IGoogleConnection, SystemLogModel } from '../models';
import { decryptSecret, encryptSecret } from '../utils/crypto';
import { logger } from '../utils/logger';

export const CLASSROOM_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.students',
  'https://www.googleapis.com/auth/classroom.rosters.readonly',
  'https://www.googleapis.com/auth/classroom.profile.emails',
  'https://www.googleapis.com/auth/classroom.push-notifications',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/forms.responses.readonly',
  'https://www.googleapis.com/auth/forms.body.readonly',
];

export const GMAIL_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/gmail.send',
];

export const TEACHER_COMBINED_SCOPES = Array.from(new Set([...CLASSROOM_SCOPES, ...GMAIL_SCOPES]));

export const LOGIN_SCOPES = ['openid', 'email', 'profile'];

export function createOAuth2Client(redirectUri: string): Auth.OAuth2Client {
  return new google.auth.OAuth2(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, redirectUri);
}

export function getRedirectUriForPurpose(
  purpose: 'LOGIN' | 'CLASSROOM' | 'GMAIL'
): string {
  switch (purpose) {
    case 'CLASSROOM':
      return env.GOOGLE_CLASSROOM_REDIRECT_URI;
    case 'GMAIL':
      return env.GOOGLE_GMAIL_REDIRECT_URI;
    case 'LOGIN':
    default:
      return env.GOOGLE_LOGIN_REDIRECT_URI;
  }
}

export function buildAuthorizationUrl(
  purpose: 'LOGIN' | 'CLASSROOM' | 'GMAIL',
  state: string,
  accountRole?: GoogleAccountRole
): string {
  const redirectUri = getRedirectUriForPurpose(purpose);
  const client = createOAuth2Client(redirectUri);

  const scopes =
    purpose === 'LOGIN'
      ? LOGIN_SCOPES
      : accountRole === GoogleAccountRole.TEACHER
        ? TEACHER_COMBINED_SCOPES
        : purpose === 'CLASSROOM'
          ? CLASSROOM_SCOPES
          : GMAIL_SCOPES;

  return client.generateAuthUrl({
    access_type: purpose === 'LOGIN' ? 'online' : 'offline',
    prompt: purpose === 'LOGIN' ? 'select_account' : 'consent',
    scope: scopes,
    state,
    include_granted_scopes: true,
  });
}

export async function exchangeCodeAndFetchProfile(
  purpose: 'LOGIN' | 'CLASSROOM' | 'GMAIL',
  code: string
) {
  const redirectUri = getRedirectUriForPurpose(purpose);
  const client = createOAuth2Client(redirectUri);
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);

  const oauth2 = google.oauth2({ version: 'v2', auth: client });
  const { data: userInfo } = await oauth2.userinfo.get();

  if (!userInfo.email || !userInfo.id) {
    throw new Error('Google userinfo response missing email or id');
  }

  return {
    tokens,
    email: userInfo.email.toLowerCase(),
    name: userInfo.name || userInfo.email,
    picture: userInfo.picture ?? undefined,
    subjectId: userInfo.id,
    scopes: tokens.scope ? tokens.scope.split(' ') : [],
  };
}

export async function upsertGoogleConnection(params: {
  userId: mongoose.Types.ObjectId | string;
  accountRole?: GoogleAccountRole;
  serviceRole: GoogleServiceRole;
  email: string;
  name?: string;
  subjectId: string;
  accessToken?: string | null;
  refreshToken?: string | null;
  expiryDate?: number | null;
  scopes: string[];
}): Promise<IGoogleConnection> {
  const accountRole = params.accountRole ?? GoogleAccountRole.TEACHER;
  const existing = await GoogleConnectionModel.findOne({
    userId: params.userId,
    accountRole,
    serviceRole: params.serviceRole,
  });

  if (!params.refreshToken && !existing?.encryptedRefreshToken) {
    throw new Error(
      'Google did not return a refresh token. Please revoke prior app access or reconnect with consent.'
    );
  }

  const encryptedRefreshToken = params.refreshToken
    ? encryptSecret(params.refreshToken)
    : existing!.encryptedRefreshToken;
  const encryptedAccessToken = params.accessToken
    ? encryptSecret(params.accessToken)
    : existing?.encryptedAccessToken;

  const doc = await GoogleConnectionModel.findOneAndUpdate(
    { userId: params.userId, accountRole, serviceRole: params.serviceRole },
    {
      $set: {
        googleAccountEmail: params.email,
        googleAccountName: params.name,
        googleSubjectId: params.subjectId,
        encryptedAccessToken,
        encryptedRefreshToken,
        accessTokenExpiresAt: params.expiryDate ? new Date(params.expiryDate) : undefined,
        scopes: params.scopes,
        health: ConnectionHealth.HEALTHY,
        lastCheckedAt: new Date(),
        lastRefreshedAt: new Date(),
        lastError: undefined,
        isRevoked: false,
      },
    },
    { upsert: true, new: true }
  );

  // Safe migration: if TEACHER connects with combined Classroom + Gmail scopes, remove any legacy separate GMAIL row
  if (
    accountRole === GoogleAccountRole.TEACHER &&
    params.serviceRole === GoogleServiceRole.CLASSROOM &&
    params.scopes.includes('https://www.googleapis.com/auth/gmail.send')
  ) {
    await GoogleConnectionModel.deleteOne({
      userId: params.userId,
      accountRole: GoogleAccountRole.TEACHER,
      serviceRole: GoogleServiceRole.GMAIL,
    });
  }

  await SystemLogModel.create({
    userId: params.userId,
    level: 'INFO',
    category: 'OAUTH',
    message: `Connected ${accountRole} Google ${params.serviceRole} account (${params.email})`,
    details: { accountRole, serviceRole: params.serviceRole, scopesCount: params.scopes.length },
  });

  return doc;
}

/**
 * Returns an authorized OAuth2Client with fresh access token for a user's Classroom or Gmail connection.
 * Automatically handles token refresh and records connection health if revoked or expired.
 */
export async function getAuthorizedOAuthClient(
  userId: mongoose.Types.ObjectId | string,
  serviceRole: GoogleServiceRole,
  accountRoleOverride?: GoogleAccountRole
): Promise<{ client: Auth.OAuth2Client; connection: IGoogleConnection }> {
  let connection: IGoogleConnection | null = null;

  if (accountRoleOverride) {
    connection = await GoogleConnectionModel.findOne({
      userId,
      accountRole: accountRoleOverride,
      serviceRole,
      isRevoked: false,
    });
  } else if (serviceRole === GoogleServiceRole.GMAIL) {
    // Prefer combined TEACHER connection with gmail.send scope, or legacy TEACHER GMAIL connection
    const teacherCombined = await GoogleConnectionModel.findOne({
      userId,
      accountRole: GoogleAccountRole.TEACHER,
      isRevoked: false,
      scopes: 'https://www.googleapis.com/auth/gmail.send',
    });
    connection =
      teacherCombined ??
      (await GoogleConnectionModel.findOne({
        userId,
        serviceRole: GoogleServiceRole.GMAIL,
        isRevoked: false,
      }));
  } else {
    const candidates = await GoogleConnectionModel.find({
      userId,
      serviceRole,
      isRevoked: false,
    });
    const priority: GoogleAccountRole[] = [
      GoogleAccountRole.TEACHER,
      GoogleAccountRole.OPERATOR,
      GoogleAccountRole.DEVELOPER,
    ];
    for (const role of priority) {
      const found = candidates.find((c) => c.accountRole === role);
      if (found) {
        connection = found;
        break;
      }
    }
    if (!connection && candidates.length > 0) {
      connection = candidates[0];
    }
  }

  if (!connection) {
    throw new Error(`No active ${serviceRole} Google connection found`);
  }

  const refreshToken = decryptSecret(connection.encryptedRefreshToken);
  const redirectUri = getRedirectUriForPurpose(
    serviceRole === GoogleServiceRole.CLASSROOM ? 'CLASSROOM' : 'GMAIL'
  );
  const client = createOAuth2Client(redirectUri);
  client.setCredentials({ refresh_token: refreshToken });

  try {
    const tokenRes = await client.getAccessToken();
    if (!tokenRes.token) {
      throw new Error('Empty access token returned during refresh');
    }

    connection.health = ConnectionHealth.HEALTHY;
    connection.lastCheckedAt = new Date();
    connection.lastRefreshedAt = new Date();
    connection.lastError = undefined;
    await connection.save();

    return { client, connection };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'OAuth token refresh failed';
    const isInvalidGrant =
      message.includes('invalid_grant') ||
      message.includes('Token has been expired or revoked') ||
      message.includes('admin_policy_enforced');

    connection.health = isInvalidGrant
      ? ConnectionHealth.NEEDS_REAUTH
      : ConnectionHealth.ERROR;
    connection.lastCheckedAt = new Date();
    connection.lastError = message;
    await connection.save();

    await SystemLogModel.create({
      userId,
      level: 'ERROR',
      category: 'OAUTH',
      message: `Google ${serviceRole} token refresh failed: ${message}`,
      details: { serviceRole, isInvalidGrant },
    });

    logger.error({ userId, serviceRole, message }, 'OAuth token refresh failed');
    throw err;
  }
}

export async function disconnectGoogleConnection(
  userId: mongoose.Types.ObjectId | string,
  serviceRole: GoogleServiceRole,
  accountRole?: GoogleAccountRole
): Promise<void> {
  const query: Record<string, unknown> = { userId, serviceRole };
  if (accountRole) query.accountRole = accountRole;
  const connection = await GoogleConnectionModel.findOne(query);
  if (!connection) return;

  try {
    const refreshToken = decryptSecret(connection.encryptedRefreshToken);
    const client = createOAuth2Client(
      getRedirectUriForPurpose(serviceRole === GoogleServiceRole.CLASSROOM ? 'CLASSROOM' : 'GMAIL')
    );
    await client.revokeToken(refreshToken);
  } catch (err) {
    logger.warn({ err, userId, serviceRole }, 'Google token revocation returned error (continuing local removal)');
  }

  await GoogleConnectionModel.deleteOne({ _id: connection._id });

  await SystemLogModel.create({
    userId,
    level: 'INFO',
    category: 'OAUTH',
    message: `Disconnected Google ${serviceRole} account (${connection.googleAccountEmail})`,
  });
}

export async function checkConnectionHealth(
  userId: mongoose.Types.ObjectId | string,
  serviceRole: GoogleServiceRole,
  accountRole?: GoogleAccountRole
) {
  try {
    const { connection } = await getAuthorizedOAuthClient(userId, serviceRole, accountRole);
    return {
      connected: true,
      accountRole: connection.accountRole,
      serviceRole,
      email: connection.googleAccountEmail,
      name: connection.googleAccountName,
      scopes: connection.scopes,
      health: connection.health,
      lastCheckedAt: connection.lastCheckedAt,
      lastRefreshedAt: connection.lastRefreshedAt,
    };
  } catch (err: unknown) {
    const query: Record<string, unknown> = { userId, serviceRole };
    if (accountRole) query.accountRole = accountRole;
    const existing = await GoogleConnectionModel.findOne(query);
    if (!existing) {
      return {
        connected: false,
        serviceRole,
        health: ConnectionHealth.DISCONNECTED,
        scopes: [],
      };
    }
    return {
      connected: true,
      serviceRole,
      email: existing.googleAccountEmail,
      name: existing.googleAccountName,
      scopes: existing.scopes,
      health: existing.health,
      lastError: existing.lastError || (err instanceof Error ? err.message : 'Connection error'),
      lastCheckedAt: existing.lastCheckedAt,
    };
  }
}
