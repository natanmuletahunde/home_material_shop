import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { TokensView } from '@hm/shared';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import type { Express } from 'express';
import mongoose from 'mongoose';
import request, { type Response } from 'supertest';
import { expect, inject } from 'vitest';
import YAML from 'yaml';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { connectDatabase, setupDatabase } from '../src/platform/database';
import { noRoadDistance } from '../src/platform/distance';
import type { Deps } from '../src/platform/http';
import { createLogger } from '../src/platform/logger';
import { MemoryPushSender } from '../src/platform/push';
import { MemorySmsSender } from '../src/platform/sms';
import { LocalFileStorage } from '../src/platform/storage';

export const testEnv = {
  NODE_ENV: 'test',
  MONGODB_URI: 'mongodb://unused',
  JWT_SECRET: 'j'.repeat(32),
  OTP_PEPPER: 'p'.repeat(32),
  FIELD_ENCRYPTION_KEY: 'ab'.repeat(32),
  SMS_PROVIDER: 'fake',
  STORAGE_PROVIDER: 'local',
};

interface Operation {
  operationId: string;
  'x-roles': string[];
  responses: Record<string, unknown>;
}
type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
export const design = YAML.parse(
  readFileSync(new URL('../../../docs/design/openapi.yaml', import.meta.url), 'utf8'),
) as { paths: Record<string, Partial<Record<Method, Operation>>> };

const ajv = new Ajv2020({ strict: false, allErrors: true });
(addFormats as unknown as (instance: Ajv2020) => void)(ajv);
ajv.addSchema(design, 'design');
const pointer = (...parts: string[]) =>
  parts.map((part) => encodeURIComponent(part.replaceAll('~', '~0').replaceAll('/', '~1'))).join('/');

/** Finds "/suppliers/{supplierId}" for "/suppliers/66f0…?limit=2". */
function designPath(address: string): string {
  const plain = address.split('?')[0] ?? '';
  if (design.paths[plain]) return plain;
  const matches = (template: string) => new RegExp(`^${template.replace(/\{\w+\}/g, '[^/]+')}$`).test(plain);
  return Object.keys(design.paths).find(matches) ?? plain;
}

/** Fails when a response does not match the approved API design. */
export function expectDesigned(method: Method, address: string, response: Response): void {
  const path = designPath(address);
  const operation = design.paths[path]?.[method];
  expect(operation, `${method} ${path} is not in the design`).toBeDefined();
  const status = String(response.status);
  expect(Object.keys(operation?.responses ?? {}), `${method} ${path} answered ${status}`).toContain(status);
  const documented = operation?.responses[status] as { $ref?: string; content?: object };
  if (documented.$ref) {
    const validate = ajv.compile({ $ref: 'design#/components/schemas/Error' });
    expect(validate(response.body), JSON.stringify(validate.errors)).toBe(true);
  } else if (documented.content) {
    const location = pointer(
      'paths',
      path,
      method,
      'responses',
      status,
      'content',
      'application/json',
      'schema',
    );
    const validate = ajv.compile({ $ref: `design#/${location}` });
    expect(validate(response.body), JSON.stringify(validate.errors)).toBe(true);
  } else {
    expect(response.text).toBe('');
  }
}

export interface TestApi {
  app: Express;
  deps: Deps;
  sms: MemorySmsSender;
  push: MemoryPushSender;
  logs: string[];
  /** Moves the clock of the API forward. */
  advance(seconds: number): void;
  call(method: Method, path: string, options?: CallOptions): Promise<Response>;
  login(phone: string, name?: string): Promise<TokensView>;
}
export interface CallOptions {
  body?: unknown;
  token?: string;
  headers?: Record<string, string>;
}

/** Uploaded files of this test run, in a temporary folder of their own. */
let files: string | undefined;

export async function startApi(): Promise<TestApi> {
  const uri = new URL(inject('mongoUri'));
  uri.pathname = `/test_${randomUUID().slice(0, 8)}`;
  await connectDatabase(uri.toString());
  await setupDatabase();

  let offset = 0;
  const logs: string[] = [];
  const sms = new MemorySmsSender();
  files = mkdtempSync(path.join(tmpdir(), 'hm-files-'));
  const now = () => new Date(Date.now() + offset);
  const config = loadConfig(testEnv);
  const storage = new LocalFileStorage(files, config.PUBLIC_URL, config.JWT_SECRET, now);
  const push = new MemoryPushSender();
  const deps: Deps = { config, sms, storage, push, roads: noRoadDistance, now };
  const app = createApp(deps, createLogger('info', { write: (line) => void logs.push(line) }), storage);

  const call: TestApi['call'] = async (method, path, { body, token, headers = {} } = {}) => {
    const pending = request(app)[method](`/api/v1${path}`).set(headers);
    if (token) pending.set('Authorization', `Bearer ${token}`);
    const response = await (body === undefined ? pending : pending.send(body as object));
    expectDesigned(method, path, response);
    return response;
  };
  return {
    app,
    deps,
    sms,
    push,
    logs,
    advance: (seconds) => {
      offset += seconds * 1000;
    },
    call,
    login: async (phone, name = 'Test Person') => {
      expect((await call('post', '/auth/otp', { body: { phone } })).status).toBe(202);
      const body = { phone, code: sms.lastCode(phone), name, consentVersion: '1', device: 'Test phone' };
      const response = await call('post', '/auth/otp/verify', { body });
      expect(response.status).toBe(200);
      return response.body as TokensView;
    },
  };
}

export async function stopApi(): Promise<void> {
  if (files) rmSync(files, { recursive: true, force: true });
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

let counter = 0;
/** A different valid number each time, so limits per number do not mix between tests. */
export function newPhone(): string {
  counter += 1;
  return `+2519${String(10_000_000 + counter)}`;
}
