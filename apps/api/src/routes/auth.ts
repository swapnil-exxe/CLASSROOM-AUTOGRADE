import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { GoogleServiceRole } from '@autograde/shared';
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
  res.json({
    authenticated: true,
    user: {
      id: user._id,
      email: user.email,
      name: user.name,
      picture: user.picture,
      role: user.role,
    },
  });
});

router.post('/logout', (req: Request, res: Response) => {
  req.session.destroy((err) => {
    if (err) {
      logger.error({ err }, 'Session destroy failed');
    }
    res.clearCookie('connect.sid');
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

  const state = crypto.randomBytes(24).toString('hex');
  req.session.oauthState = state;
  req.session.oauthPurpose = purpose;

  const url = buildAuthorizationUrl(purpose, state);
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

      res.redirect(`${env.FRONTEND_URL}/`);
      return;
    }

    if (!req.session?.userId) {
      res.redirect(`${env.FRONTEND_URL}/login?error=session_expired`);
      return;
    }

    const serviceRole =
      purpose === 'CLASSROOM' ? GoogleServiceRole.CLASSROOM : GoogleServiceRole.GMAIL;

    await upsertGoogleConnection({
      userId: req.session.userId,
      serviceRole,
      email: profile.email,
      name: profile.name,
      subjectId: profile.subjectId,
      refreshToken: profile.tokens.refresh_token,
      expiryDate: profile.tokens.expiry_date,
      scopes: profile.scopes,
    });

    req.session.oauthState = undefined;
    req.session.oauthPurpose = undefined;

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
    .select('-encryptedRefreshToken')
    .lean();

  const classroom = connections.find((c) => c.serviceRole === GoogleServiceRole.CLASSROOM);
  const gmail = connections.find((c) => c.serviceRole === GoogleServiceRole.GMAIL);

  res.json({
    classroom: classroom ?? { connected: false, serviceRole: GoogleServiceRole.CLASSROOM, health: 'DISCONNECTED', scopes: [] },
    gmail: gmail ?? { connected: false, serviceRole: GoogleServiceRole.GMAIL, health: 'DISCONNECTED', scopes: [] },
  });
});

router.post('/connections/:role/health', requireAuth, async (req: Request, res: Response) => {
  const roleParam = String(req.params.role).toUpperCase();
  if (roleParam !== GoogleServiceRole.CLASSROOM && roleParam !== GoogleServiceRole.GMAIL) {
    res.status(400).json({ error: 'Invalid service role' });
    return;
  }
  const result = await checkConnectionHealth(req.session.userId!, roleParam as GoogleServiceRole);
  res.json(result);
});

router.delete('/connections/:role', requireAuth, async (req: Request, res: Response) => {
  const roleParam = String(req.params.role).toUpperCase();
  if (roleParam !== GoogleServiceRole.CLASSROOM && roleParam !== GoogleServiceRole.GMAIL) {
    res.status(400).json({ error: 'Invalid service role' });
    return;
  }
  await disconnectGoogleConnection(req.session.userId!, roleParam as GoogleServiceRole);
  res.json({ success: true });
});

export default router;
