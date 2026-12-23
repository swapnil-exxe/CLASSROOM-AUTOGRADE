import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { GoogleAccountRole, GoogleServiceRole } from '@autograde/shared';
import {
  GoogleConnectionModel,
  SyncStateModel,
  UserModel,
} from '../models';
import { upsertGoogleConnection } from '../services/googleAuthService';
import { queueService } from '../services/queueService';
import { syncEventBus } from '../services/syncEventBus';
import { syncOrchestrator } from '../services/syncOrchestrator';

let mongoServer: MongoMemoryServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
});

describe('Intelligent Sync Orchestrator & Recovery', () => {
  it('isolates account failures so one expired connection does not block other accounts', async () => {
    const user = await UserModel.create({ email: 'teacher@school.edu', name: 'Pranav Sir' });

    await upsertGoogleConnection({
      userId: user._id,
      accountRole: GoogleAccountRole.TEACHER,
      serviceRole: GoogleServiceRole.CLASSROOM,
      email: 'teacher@school.edu',
      subjectId: 't-1',
      refreshToken: 'invalid-refresh',
      scopes: [],
    });
    await upsertGoogleConnection({
      userId: user._id,
      accountRole: GoogleAccountRole.OPERATOR,
      serviceRole: GoogleServiceRole.CLASSROOM,
      email: 'operator@gmail.com',
      subjectId: 'o-1',
      refreshToken: 'invalid-refresh-2',
      scopes: [],
    });

    const events: string[] = [];
    const unsub = syncEventBus.subscribeUser(String(user._id), (ev) => {
      events.push(`${ev.type}:${ev.accountRole}`);
    });

    const results = await syncOrchestrator.syncAllConnectedAccounts(String(user._id), 'LOGIN');
    unsub();

    expect(results).toHaveLength(2);
    expect(events).toContain('sync:started:TEACHER');
    expect(events).toContain('sync:started:OPERATOR');

    const states = await SyncStateModel.find({ userId: user._id }).lean();
    expect(states).toHaveLength(2);
  });

  it('prevents overlapping syncs for the same account using atomic lockUntil', async () => {
    const user = await UserModel.create({ email: 'teacher@school.edu', name: 'Pranav Sir' });
    await SyncStateModel.create({
      userId: user._id,
      accountRole: GoogleAccountRole.OPERATOR,
      status: 'SYNCING',
      lockUntil: new Date(Date.now() + 60_000),
    });

    const res = await syncOrchestrator.syncSingleAccount(
      String(user._id),
      GoogleAccountRole.OPERATOR,
      'MANUAL'
    );
    expect(res.skipped).toBe(true);
  });

  it('recovers interrupted SYNCING states on server restart', async () => {
    const user = await UserModel.create({ email: 'teacher@school.edu', name: 'Pranav Sir' });
    await SyncStateModel.create({
      userId: user._id,
      accountRole: GoogleAccountRole.TEACHER,
      status: 'SYNCING',
      currentResource: 'submissions',
      lockUntil: new Date(Date.now() + 60_000),
    });

    const enqueueSpy = vi.spyOn(queueService, 'enqueue').mockResolvedValue({
      queued: false,
      driver: 'in-process',
    });

    await syncOrchestrator.recoverInterruptedSyncs();

    expect(enqueueSpy).toHaveBeenCalledTimes(1);
    const updated = await SyncStateModel.findOne({
      userId: user._id,
      accountRole: GoogleAccountRole.TEACHER,
    });
    expect(updated?.status).toBe('DELAYED');
    expect(updated?.lockUntil).toBeUndefined();
    enqueueSpy.mockRestore();
  });

  it('falls back to non-blocking in-process execution when Redis is unavailable', async () => {
    let executed = false;
    const outcome = await queueService.enqueue(
      'account-sync',
      { userId: 'u-1', trigger: 'LOGIN' },
      async () => {
        executed = true;
      }
    );

    expect(outcome.driver).toBe('in-process');
    await new Promise((r) => setTimeout(r, 20));
    expect(executed).toBe(true);
  });
});
