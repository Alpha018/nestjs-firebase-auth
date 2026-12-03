import { NestFastifyApplication, FastifyAdapter } from '@nestjs/platform-fastify';
import { INestApplicationContext, INestApplication } from '@nestjs/common';
import { TestingModule, Test } from '@nestjs/testing';
import fastifyCookie from '@fastify/cookie';
import cookieParser from 'cookie-parser';
import request from 'supertest';

import { SessionProbeController } from './controller/session-probe.controller';
import { FirebaseAdminModule, FirebaseProvider } from '../src';

interface Harness {
  app: INestApplicationContext;
  provider: FirebaseProvider;
  server: any;
}

type Adapter = 'express' | 'fastify';

const COOKIE_NAME = '__session';
const decoded = { uid: 'user-1' } as any;

/**
 * Boots a real Nest application on the given HTTP adapter. Firebase itself is not contacted:
 * the provider's verifiers are stubbed, so the test exercises how each adapter exposes the cookie.
 */
const createApp = async (adapter: Adapter, withCookiePlugin: boolean): Promise<Harness> => {
  const moduleRef: TestingModule = await Test.createTestingModule({
    imports: [
      FirebaseAdminModule.forRoot({
        auth: { config: { sessionCookie: { name: COOKIE_NAME } } },
        options: { projectId: 'demo-session-cookie' },
      }),
    ],
    controllers: [SessionProbeController],
  }).compile();

  if (adapter === 'express') {
    const app: INestApplication = moduleRef.createNestApplication();
    if (withCookiePlugin) {
      app.use(cookieParser());
    }
    await app.init();
    return { provider: app.get(FirebaseProvider), server: app.getHttpServer(), app };
  }

  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  if (withCookiePlugin) {
    await app.register(fastifyCookie);
  }
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return { provider: app.get(FirebaseProvider), server: app.getHttpServer(), app };
};

describe.each<[Adapter, boolean]>([
  ['express', false],
  ['express', true],
  ['fastify', false],
  ['fastify', true],
])('Session cookie on %s (cookie plugin: %s)', (adapter, withCookiePlugin) => {
  let harness: Harness;
  let verifySessionCookie: jest.SpyInstance;
  let verifyIdToken: jest.Mock;

  beforeAll(async () => {
    harness = await createApp(adapter, withCookiePlugin);
  });

  afterAll(async () => {
    await harness.app.close();
  });

  beforeEach(() => {
    verifySessionCookie = jest
      .spyOn(harness.provider, 'verifySessionCookie')
      .mockResolvedValue(decoded);
    verifyIdToken = jest.fn().mockResolvedValue(decoded);
    jest.spyOn(harness.provider, 'auth', 'get').mockReturnValue({ verifyIdToken } as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('reads the session cookie and verifies it as a session cookie', async () => {
    const response = await request(harness.server)
      .get('/probe')
      .set('Cookie', `${COOKIE_NAME}=session-value`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ uid: 'user-1' });
    expect(verifySessionCookie).toHaveBeenCalledWith('session-value', false, undefined);
    expect(verifyIdToken).not.toHaveBeenCalled();
  });

  it('finds the cookie among several others', async () => {
    await request(harness.server)
      .get('/probe')
      .set('Cookie', `theme=dark; ${COOKIE_NAME}=session-value; locale=es`)
      .expect(200);

    expect(verifySessionCookie).toHaveBeenCalledWith('session-value', false, undefined);
  });

  it('decodes a percent-encoded cookie value', async () => {
    await request(harness.server)
      .get('/probe')
      .set('Cookie', `${COOKIE_NAME}=a%2Bb%3Dc`)
      .expect(200);

    expect(verifySessionCookie).toHaveBeenCalledWith('a+b=c', false, undefined);
  });

  it('prefers the Authorization header over the cookie by default', async () => {
    await request(harness.server)
      .get('/probe')
      .set('Authorization', 'Bearer id-token')
      .set('Cookie', `${COOKIE_NAME}=session-value`)
      .expect(200);

    expect(verifyIdToken).toHaveBeenCalledWith('id-token', false);
    expect(verifySessionCookie).not.toHaveBeenCalled();
  });

  it('answers 401 when neither a header token nor the cookie is present', async () => {
    const response = await request(harness.server).get('/probe').set('Cookie', 'theme=dark');

    expect(response.status).toBe(401);
    expect(response.body.code).toBe('FIREBASE_AUTH_TOKEN_NOT_FOUND');
  });

  it('ignores a cookie with a different name', async () => {
    const response = await request(harness.server)
      .get('/probe')
      .set('Cookie', 'other=session-value');

    expect(response.status).toBe(401);
    expect(verifySessionCookie).not.toHaveBeenCalled();
  });
});
