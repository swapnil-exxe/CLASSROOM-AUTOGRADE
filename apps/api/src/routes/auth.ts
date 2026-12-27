import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { GoogleAccountRole, GoogleServiceRole } from '@autograde/shared';
import { env } from '../config/env';
import { requireAuth } from '../middleware/auth';
import { AutomationSettingsModel, GoogleConnectionModel, UserModel } from '../models';
import {
  buildAuthorizationUrl,
  checkConnectionHealth,
  disconnectGoogleConnection,
  exchangeCodeAndFetchProfile,
  upsertGoogleConnection,
} from '../services/googleAuthService';
import { syncOrchestrator } from '../services/syncOrchestrator';
import { logger } from '../utils/logger';

const router = Router();

router.get('/me', async (req: Request, res: Response) => {
  if (!req.session?.userId) {
    res.json({ authenticated: false, user: null });
    return;
  }
  const user = await UserModel.findById(req.session.userId).lean();
  if (!user) {
    req.session.destroy(() => {});
    res.json({ authenticated: false, user: null });
    return;
  }

  // Trigger non-blocking background sync on session resume if stale (> 3 minutes)
  const settings = await AutomationSettingsModel.findOne({ userId: user._id }).lean();
  const staleMs = 3 * 60 * 1000;
  if (!settings?.lastWorkerRunAt || Date.now() - new Date(settings.lastWorkerRunAt).getTime() > staleMs) {
    syncOrchestrator.triggerLoginSync(String(user._id)).catch(() => {});
  }

  res.json({
    authenticated: true,
    user: {
      id: user._id,
      email: user.email,
      name: user.name,
      picture: user.picture,
      role: user.role,
      themePreference: user.themePreference ?? 'light',
    },
  });
});

router.patch('/theme', async (req: Request, res: Response) => {
  if (!req.session?.userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const { theme } = req.body as { theme?: 'light' | 'dark' };
  if (theme !== 'light' && theme !== 'dark') {
    res.status(400).json({ error: 'theme must be "light" or "dark"' });
    return;
  }
  await UserModel.findByIdAndUpdate(req.session.userId, { $set: { themePreference: theme } });
  res.json({ ok: true, theme });
});

router.post('/logout', (req: Request, res: Response) => {
  req.session.destroy((err) => {
    if (err) {
      logger.error({ err }, 'Session destroy failed');
    }
    res.clearCookie('connect.sid', {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: env.NODE_ENV === 'production',
    });
    res.json({ success: true });
  });
});

// Start OAuth flow for LOGIN, CLASSROOM, or GMAIL
router.get('/google/:purpose/start', (req: Request, res: Response) => {
  const purposeParam = String(req.params.purpose).toUpperCase();
  if (!['LOGIN', 'CLASSROOM', 'GMAIL'].includes(purposeParam)) {
    res.status(400).json({ error: 'Invalid OAuth purpose' });
    return;
  }
  const purpose = purposeParam as 'LOGIN' | 'CLASSROOM' | 'GMAIL';

  if (purpose !== 'LOGIN' && !req.session?.userId) {
    res.status(401).json({ error: 'Please sign in before connecting Classroom or Gmail' });
    return;
  }

  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    res.status(503).json({
      error: 'Google OAuth credentials are not configured on the server (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).',
    });
    return;
  }

  const accountRoleParam = String(req.query.accountRole || 'TEACHER').toUpperCase();
  const accountRole = ['DEVELOPER', 'TEACHER', 'OPERATOR'].includes(accountRoleParam)
    ? (accountRoleParam as GoogleAccountRole)
    : GoogleAccountRole.TEACHER;

  const state = crypto.randomBytes(24).toString('hex');
  req.session.oauthState = state;
  req.session.oauthPurpose = purpose;
  req.session.oauthAccountRole = accountRole;

  const url = buildAuthorizationUrl(purpose, state, accountRole);
  res.json({ url });
});

async function handleOAuthCallback(
  req: Request,
  res: Response,
  purpose: 'LOGIN' | 'CLASSROOM' | 'GMAIL'
) {
  const { code, state, error } = req.query;

  if (error) {
    res.redirect(`${env.FRONTEND_URL}/connections?oauth_error=${encodeURIComponent(String(error))}`);
    return;
  }

  if (!code || !state || state !== req.session?.oauthState || req.session?.oauthPurpose !== purpose) {
    res.redirect(`${env.FRONTEND_URL}/connections?oauth_error=invalid_state`);
    return;
  }

  try {
    const profile = await exchangeCodeAndFetchProfile(purpose, String(code));

    if (purpose === 'LOGIN') {
      const user = await UserModel.findOneAndUpdate(
        { email: profile.email },
        {
          $set: {
            name: profile.name,
            picture: profile.picture,
            googleSubjectId: profile.subjectId,
            lastLoginAt: new Date(),
          },
        },
        { upsert: true, new: true }
      );

      await AutomationSettingsModel.findOneAndUpdate(
        { userId: user._id },
        { $setOnInsert: { userId: user._id } },
        { upsert: true }
      );

      req.session.userId = String(user._id);
      req.session.userEmail = user.email;
      req.session.userRole = user.role;
      req.session.oauthState = undefined;
      req.session.oauthPurpose = undefined;

      // Immediately start non-blocking background sync on login
      syncOrchestrator.triggerLoginSync(String(user._id)).catch(() => {});

      res.redirect(`${env.FRONTEND_URL}/`);
      return;
    }

    if (!req.session?.userId) {
      res.redirect(`${env.FRONTEND_URL}/login?error=session_expired`);
      return;
    }

    const serviceRole =
      purpose === 'CLASSROOM' ? GoogleServiceRole.CLASSROOM : GoogleServiceRole.GMAIL;
    const accountRole = req.session.oauthAccountRole ?? GoogleAccountRole.TEACHER;

    await upsertGoogleConnection({
      userId: req.session.userId,
      accountRole,
      serviceRole,
      email: profile.email,
      name: profile.name,
      subjectId: profile.subjectId,
      accessToken: profile.tokens.access_token,
      refreshToken: profile.tokens.refresh_token,
      expiryDate: profile.tokens.expiry_date,
      scopes: profile.scopes,
    });

    req.session.oauthState = undefined;
    req.session.oauthPurpose = undefined;
    req.session.oauthAccountRole = undefined;

    if (serviceRole === GoogleServiceRole.CLASSROOM) {
      syncOrchestrator.triggerAccountSync(req.session.userId, accountRole).catch(() => {});
    }

    res.redirect(
      `${env.FRONTEND_URL}/connections?connected=${serviceRole.toLowerCase()}`
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'OAuth callback failed';
    logger.error({ err, purpose }, 'OAuth callback failed');
    res.redirect(`${env.FRONTEND_URL}/connections?oauth_error=${encodeURIComponent(msg)}`);
  }
}

router.get('/google/login/callback', (req, res) => handleOAuthCallback(req, res, 'LOGIN'));
router.get('/google/classroom/callback', (req, res) => handleOAuthCallback(req, res, 'CLASSROOM'));
router.get('/google/gmail/callback', (req, res) => handleOAuthCallback(req, res, 'GMAIL'));

// Connection status & health endpoints (never expose tokens)
router.get('/connections', requireAuth, async (req: Request, res: Response) => {
  const userId = req.session.userId!;
  const connections = await GoogleConnectionModel.find({ userId })
    .select('-encryptedRefreshToken -encryptedAccessToken')
    .lean();

  const findConn = (accountRole: GoogleAccountRole, serviceRole: GoogleServiceRole) =>
    connections.find((c) => c.accountRole === accountRole && c.serviceRole === serviceRole) ?? {
      connected: false,
      accountRole,
      serviceRole,
      health: 'DISCONNECTED',
      scopes: [],
    };

  const teacherClassroom = findConn(GoogleAccountRole.TEACHER, GoogleServiceRole.CLASSROOM);
  const teacherLegacyGmail = connections.find(
    (c) => c.accountRole === GoogleAccountRole.TEACHER && c.serviceRole === GoogleServiceRole.GMAIL
  );
  const teacherMerged =
    'googleAccountEmail' in teacherClassroom
      ? {
          ...teacherClassroom,
          hasGmailScope: teacherClassroom.scopes.includes(
            'https://www.googleapis.com/auth/gmail.send'
          ),
        }
      : teacherLegacyGmail
        ? {
            ...teacherLegacyGmail,
            hasGmailScope: true,
          }
        : teacherClassroom;

  const classroom =
    connections.find((c) => c.serviceRole === GoogleServiceRole.CLASSROOM && !c.isRevoked) ??
    teacherClassroom;
  const gmail =
    connections.find(
      (c) =>
        !c.isRevoked &&
        (c.serviceRole === GoogleServiceRole.GMAIL ||
          (c.accountRole === GoogleAccountRole.TEACHER &&
            c.scopes.includes('https://www.googleapis.com/auth/gmail.send')))
    ) ?? findConn(GoogleAccountRole.TEACHER, GoogleServiceRole.GMAIL);

  res.json({
    classroom,
    gmail,
    accounts: {
      developer: {
        classroom: findConn(GoogleAccountRole.DEVELOPER, GoogleServiceRole.CLASSROOM),
      },
      operator: {
        classroom: findConn(GoogleAccountRole.OPERATOR, GoogleServiceRole.CLASSROOM),
      },
      teacher: teacherMerged,
    },
  });
});

router.post('/connections/:role/health', requireAuth, async (req: Request, res: Response) => {
  const roleParam = String(req.params.role).toUpperCase();
  if (roleParam !== GoogleServiceRole.CLASSROOM && roleParam !== GoogleServiceRole.GMAIL) {
    res.status(400).json({ error: 'Invalid service role' });
    return;
  }
  const accountRole = req.query.accountRole
    ? (String(req.query.accountRole).toUpperCase() as GoogleAccountRole)
    : undefined;
  const result = await checkConnectionHealth(
    req.session.userId!,
    roleParam as GoogleServiceRole,
    accountRole
  );
  res.json(result);
});

router.delete('/connections/:role', requireAuth, async (req: Request, res: Response) => {
  const roleParam = String(req.params.role).toUpperCase();
  if (roleParam !== GoogleServiceRole.CLASSROOM && roleParam !== GoogleServiceRole.GMAIL) {
    res.status(400).json({ error: 'Invalid service role' });
    return;
  }
  const accountRole = req.query.accountRole
    ? (String(req.query.accountRole).toUpperCase() as GoogleAccountRole)
    : undefined;
  await disconnectGoogleConnection(
    req.session.userId!,
    roleParam as GoogleServiceRole,
    accountRole
  );
  res.json({ success: true });
});

export default router;
