import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  normalizeActivationCode,
  redeemActivationCode,
  verifyActivationCode,
} from '../../lib/activationCodesService';

type Row = Record<string, any>;

function createFakeSupabase(options: {
  vouchers?: Row[];
  plans?: Row[];
  subscriptions?: Row[];
  rpcError?: { code: string; message: string } | null;
}) {
  const tables: Record<string, Row[]> = {
    subscription_vouchers: (options.vouchers || []).map((r) => ({ ...r })),
    subscription_plans: (
      options.plans || [
        {
          id: 'plan_monthly',
          slug: 'monthly',
          name_ar: 'الباقة الشهرية',
          duration_days: 30,
          ai_daily_limit: 60,
          is_active: true,
        },
      ]
    ).map((r) => ({ ...r })),
    user_subscriptions: (options.subscriptions || []).map((r) => ({ ...r })),
    profiles: [],
  };

  function makeBuilder(tableName: string) {
    let op: 'select' | 'update' | 'insert' | 'upsert' = 'select';
    let payload: any = null;
    const filters: Array<(row: Row) => boolean> = [];

    const execute = () => {
      const rows = tables[tableName] || (tables[tableName] = []);
      if (op === 'select') {
        return { data: rows.filter((r) => filters.every((fn) => fn(r))).map((r) => ({ ...r })), error: null };
      }
      if (op === 'update') {
        const matched = rows.filter((r) => filters.every((fn) => fn(r)));
        for (const r of matched) Object.assign(r, payload);
        return { data: matched.map((r) => ({ ...r })), error: null };
      }
      if (op === 'upsert') {
        const list = Array.isArray(payload) ? payload : [payload];
        const out: Row[] = [];
        for (const item of list) {
          const existing = rows.find((r) => r.user_id && r.user_id === item.user_id);
          if (existing) {
            Object.assign(existing, item);
            out.push({ ...existing });
          } else {
            const copy = { ...item };
            rows.push(copy);
            out.push({ ...copy });
          }
        }
        return { data: out, error: null };
      }
      const list = Array.isArray(payload) ? payload : [payload];
      rows.push(...list.map((i) => ({ ...i })));
      return { data: list.map((i) => ({ ...i })), error: null };
    };

    const builder: any = {
      select() {
        return builder;
      },
      update(p: any) {
        op = 'update';
        payload = p;
        return builder;
      },
      insert(p: any) {
        op = 'insert';
        payload = p;
        return builder;
      },
      upsert(p: any) {
        op = 'upsert';
        payload = p;
        return builder;
      },
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      ilike(col: string, pattern: string) {
        const regex = new RegExp(
          '^' + String(pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$',
          'i'
        );
        filters.push((r) => regex.test(String(r[col] ?? '')));
        return builder;
      },
      limit(n: number) {
        const prev = builder.then;
        void prev;
        const origExec = execute;
        builder.then = (resolve: any, reject: any) => {
          const res = origExec();
          return Promise.resolve({
            data: Array.isArray(res.data) ? res.data.slice(0, n) : res.data,
            error: res.error,
          }).then(resolve, reject);
        };
        return builder;
      },
      async maybeSingle() {
        const res = execute();
        return { data: res.data[0] || null, error: res.error };
      },
      async single() {
        const res = execute();
        return {
          data: res.data[0] || null,
          error: res.data[0] ? null : { code: 'PGRST116', message: 'No rows' },
        };
      },
      then(resolve: any, reject: any) {
        return Promise.resolve(execute()).then(resolve, reject);
      },
    };
    return builder;
  }

  return {
    tables,
    supabase: {
      from(name: string) {
        return makeBuilder(name);
      },
      async rpc(_fnName: string, _args: any) {
        if (options.rpcError) {
          return { data: null, error: options.rpcError };
        }
        return { data: null, error: { code: 'PGRST202', message: 'Function not found' } };
      },
      auth: {
        admin: {
          async getUserById() {
            return { data: null, error: { message: 'not mocked' } };
          },
          async updateUserById() {
            return { data: null, error: { message: 'not mocked' } };
          },
        },
      },
    } as any,
  };
}

const TEST_USER = {
  uid: 'stu_voucher_1',
  email: 'student@example.com',
  displayName: 'طالب اختبار',
  authProvider: 'firebase' as const,
  supabaseUserId: null,
};

describe('subscriptions voucher hardening: normalization & fallback', () => {
  it('normalizes Arabic/Persian digits, smart dashes, bidi markers, spaces, and lowercase consistently', () => {
    assert.equal(normalizeActivationCode('  sub–m٣٠—ab۱۲–cd٣٤  '), 'SUB-M30-AB12-CD34');
    assert.equal(normalizeActivationCode('\u200Fsub m۳۰ ab12 cd56\u200E'), 'SUB-M30-AB12-CD56');
  });

  it('falls back seamlessly on PGRST202/42883 missing RPC with zero 0012 catch-all error', async () => {
    for (const pgErr of [
      { code: 'PGRST202', message: 'Could not find the function public.redeem_subscription_voucher' },
      { code: '42883', message: 'function redeem_subscription_voucher does not exist' },
    ]) {
      const { supabase, tables } = createFakeSupabase({
        rpcError: pgErr,
        vouchers: [
          {
            code: 'SUB-M30-ABCD-1234',
            plan_id: 'plan_monthly',
            duration_days: 30,
            status: 'unused',
            expires_at: null,
          },
        ],
      });

      const preview = await verifyActivationCode({
        supabase,
        rawCode: 'sub–m٣٠—abcd–١٢٣٤',
        userId: TEST_USER.uid,
      });
      assert.equal(preview.ok, true);

      const redeemed = await redeemActivationCode({
        supabase,
        rawCode: 'sub–m٣٠—abcd–١٢٣٤',
        user: TEST_USER,
        profileMeta: { studentCode: 'MYR-1', fullName: TEST_USER.displayName, email: TEST_USER.email },
      });

      assert.equal(redeemed.ok, true);
      if (redeemed.ok) {
        assert.equal(redeemed.source, 'table_fallback');
        assert.equal(redeemed.subscription.status, 'paid_active');
      }
      assert.equal(tables.subscription_vouchers[0].status, 'redeemed');
      assert.equal(tables.user_subscriptions[0].status, 'paid_active');
    }
  });

  it('returns distinct HTTP statuses: 409 already redeemed, 410 expired, 403 revoked, 404 unknown', async () => {
    const { supabase } = createFakeSupabase({
      rpcError: { code: 'PGRST202', message: 'RPC missing' },
      vouchers: [
        {
          code: 'SUB-M30-USED-0001',
          plan_id: 'plan_monthly',
          duration_days: 30,
          status: 'redeemed',
          redeemed_by_user_id: 'other_user',
        },
        {
          code: 'SUB-M30-EXP0-0002',
          plan_id: 'plan_monthly',
          duration_days: 30,
          status: 'unused',
          expires_at: '2020-01-01T00:00:00.000Z',
        },
        {
          code: 'SUB-M30-REVK-0003',
          plan_id: 'plan_monthly',
          duration_days: 30,
          status: 'revoked',
        },
      ],
    });

    const profileMeta = { studentCode: null, fullName: TEST_USER.displayName, email: TEST_USER.email };

    const used = await redeemActivationCode({ supabase, rawCode: 'SUB-M30-USED-0001', user: TEST_USER, profileMeta });
    assert.equal(used.ok, false);
    if (!used.ok) assert.equal(used.httpStatus, 409);

    const expired = await redeemActivationCode({ supabase, rawCode: 'SUB-M30-EXP0-0002', user: TEST_USER, profileMeta });
    assert.equal(expired.ok, false);
    if (!expired.ok) assert.equal(expired.httpStatus, 410);

    const revoked = await redeemActivationCode({ supabase, rawCode: 'SUB-M30-REVK-0003', user: TEST_USER, profileMeta });
    assert.equal(revoked.ok, false);
    if (!revoked.ok) assert.equal(revoked.httpStatus, 403);

    const missing = await redeemActivationCode({ supabase, rawCode: 'SUB-M30-NOPE-9999', user: TEST_USER, profileMeta });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.httpStatus, 404);
  });
});
