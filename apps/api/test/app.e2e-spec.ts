import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';

describe('Job Tracker API (e2e)', () => {
  let app: INestApplication;
  let email: string;
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    email = `test-${Date.now()}@example.com`;
  });
  afterAll(async () => { await app.close(); });

  it('registers, authenticates and creates an application', async () => {
    const server = app.getHttpServer();
    const register = await request(server).post('/auth/register').send({ name: 'API Tester', email, password: 'StrongPass123!' }).expect(201);
    expect(register.body.email).toBe(email);
    const login = await request(server).post('/auth/login').send({ email, password: 'StrongPass123!' }).expect(200);
    const cookie = login.headers['set-cookie'][0].split(';')[0];
    const created = await request(server).post('/applications').set('Cookie', cookie).send({ roleTitle: 'QA Engineer', companyName: 'Test Systems' }).expect(201);
    expect(created.body.roleTitle).toBe('QA Engineer');
    await request(server).get('/applications').set('Cookie', cookie).expect(200);
  });
});
