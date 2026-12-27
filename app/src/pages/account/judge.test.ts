// The rules of judge.ts, one test each.
import { describe, expect, test } from 'vitest';

import { judge } from './judge';

const now = Date.parse('2026-12-23T12:00:00Z');
const days = (n: number) => new Date(now - n * 86_400_000).toISOString();
const good = { passkeys: 2, password: false, totp: false, providers: 0, devices: [] };

describe('the judgement', () => {
  test('one way back into the account comes first', () => {
    expect(judge({ ...good, passkeys: 1 }, now)).toEqual({ kind: 'oneWay' });
    expect(judge({ ...good, passkeys: 0, password: true, totp: true }, now).kind).toBe('oneWay');
  });

  test('a password with no second step', () => {
    expect(judge({ ...good, password: true }, now)).toEqual({ kind: 'noSecond' });
    expect(judge({ ...good, password: true, totp: true }, now).kind).toBe('good');
  });

  test('a device not used for seven days, but never this one', () => {
    const device = (last: number, current = false) => ({ current, lastSeen: days(last) });
    expect(judge({ ...good, devices: [device(9), device(20)] }, now)).toEqual({
      kind: 'oldDevice',
      days: 20,
    });
    expect(judge({ ...good, devices: [device(6), device(30, true)] }, now).kind).toBe('good');
  });

  test('else all is in order', () => {
    expect(judge(good, now)).toEqual({ kind: 'good' });
    expect(judge({ ...good, passkeys: 1, providers: 1 }, now).kind).toBe('good');
  });
});
