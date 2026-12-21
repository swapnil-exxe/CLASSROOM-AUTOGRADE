import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';

declare module 'express-session' {
  interface SessionData {
    userId?: string;
    userEmail?: string;
    userRole?: 'DEVELOPER' | 'TEACHER' | 'OPERATOR';
    oauthState?: string;
    oauthPurpose?: 'LOGIN' | 'CLASSROOM' | 'GMAIL';
    oauthAccountRole?: 'DEVELOPER' | 'TEACHER' | 'OPERATOR';
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.session?.userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  next();
}

export function requireRole(...roles: Array<'DEVELOPER' | 'TEACHER' | 'OPERATOR'>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.session?.userId || !req.session?.userRole) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!roles.includes(req.session.userRole)) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }
    next();
  };
}

export function requireWorkerAuth(req: Request, res: Response, next: NextFunction): void {
  const headerSecret = req.headers['x-worker-secret'];
  if (headerSecret && headerSecret === env.WORKER_AUTH_SECRET) {
    next();
    return;
  }
  if (req.session?.userId) {
    next();
    return;
  }
  res.status(401).json({ error: 'Unauthorized worker invocation' });
}
