import { describe, expect, it } from 'vitest';
import {
	isRecoveryEpoch,
	isRecoveryTarget,
	parseHold,
	parseRecoveryPlan,
	readRecoveryConfiguration,
	type RecoveryPlan
} from './recoveryConfig';

const EPOCH = 'E-20261220T1345Z';
const plan = (fields: Record<string, unknown>) =>
	JSON.stringify({ plan: 'R-1', target: 'user-sub', ...fields });

describe('recovery epoch', () => {
	it('accepts only the fixed UTC timestamp label', () => {
		expect(isRecoveryEpoch(EPOCH)).toBe(true);
		for (const value of [
			undefined,
			'',
			' E-20261220T1345Z',
			'E-20261220T1345',
			'E-2026122T1345Z',
			'e-20261220T1345Z',
			'E-20261220T134500Z',
			20261220
		]) {
			expect(isRecoveryEpoch(value), String(value)).toBe(false);
		}
	});

	it('orders labels chronologically by plain string comparison', () => {
		expect('E-20261220T1345Z' < 'E-20261220T1346Z').toBe(true);
		expect('E-20261231T2359Z' < 'E-20270101T0000Z').toBe(true);
	});
});

describe('global hold', () => {
	it('is exactly off or on; anything else is unusable', () => {
		expect(parseHold('off')).toBe(false);
		expect(parseHold('on')).toBe(true);
		for (const value of [undefined, '', 'OFF', 'false', '0', ' off', true]) {
			expect(parseHold(value), String(value)).toBeUndefined();
		}
	});
});

describe('recovery plan', () => {
	it('is absent only when the Secret is absent', () => {
		expect(parseRecoveryPlan(undefined)).toBeUndefined();
		expect(parseRecoveryPlan('')).toBe('invalid');
	});

	it('parses each phase', () => {
		expect(parseRecoveryPlan(plan({ phase: 'quiesce' }))).toEqual({
			id: 'R-1',
			target: 'user-sub',
			phase: 'quiesce'
		});
		expect(parseRecoveryPlan(plan({ phase: 'open' }))).toMatchObject({ phase: 'open' });
		expect(parseRecoveryPlan(plan({ phase: 'cancel' }))).toMatchObject({ phase: 'cancel' });
		expect(
			parseRecoveryPlan(plan({ phase: 'restore', restoreAt: '2026-12-19T08:30:00Z' }))
		).toMatchObject({
			restorePoint: { kind: 'time', at: Date.UTC(2026, 11, 19, 8, 30) }
		});
		expect(
			parseRecoveryPlan(plan({ phase: 'restore', restoreBookmark: '0000000a-0000002f-cafe' }))
		).toMatchObject({ restorePoint: { kind: 'bookmark', bookmark: '0000000a-0000002f-cafe' } });
	});

	it('keeps the target exactly as issued', () => {
		const parsed = parseRecoveryPlan(plan({ phase: 'quiesce', target: ' Mixed-Case sub ' }));
		expect(parsed).toMatchObject({ target: ' Mixed-Case sub ' });
	});

	it.each([
		['not JSON', '{phase:'],
		['not an object', '["quiesce"]'],
		['unknown key', plan({ phase: 'quiesce', note: 'x' })],
		['unknown phase', plan({ phase: 'restart' })],
		['missing plan label', JSON.stringify({ target: 'u', phase: 'quiesce' })],
		['malformed plan label', plan({ plan: '-R 1', phase: 'quiesce' })],
		['blank target', plan({ phase: 'quiesce', target: '  ' })],
		['non-string target', plan({ phase: 'quiesce', target: 7 })],
		['restore without a point', plan({ phase: 'restore' })],
		[
			'restore with both points',
			plan({ phase: 'restore', restoreAt: '2026-12-19T08:30Z', restoreBookmark: 'ab' })
		],
		['restore point outside restore', plan({ phase: 'open', restoreBookmark: 'ab' })],
		['non-UTC time', plan({ phase: 'restore', restoreAt: '2026-12-19T08:30:00+01:00' })],
		['impossible time', plan({ phase: 'restore', restoreAt: '2026-13-45T08:30Z' })],
		['malformed bookmark', plan({ phase: 'restore', restoreBookmark: 'a b' })]
	])('rejects %s', (_label, raw) => {
		expect(parseRecoveryPlan(raw)).toBe('invalid');
	});
});

describe('configuration', () => {
	const valid = { RESEARCH_STORE_RECOVERY_EPOCH: EPOCH, RESEARCH_STORE_HOLD: 'off' };

	it('is valid with an epoch and a hold setting, and the plan is optional', () => {
		expect(readRecoveryConfiguration(valid)).toEqual({
			valid: true,
			epoch: EPOCH,
			hold: false,
			plan: undefined
		});
		expect(
			readRecoveryConfiguration({
				...valid,
				RESEARCH_STORE_HOLD: 'on',
				RESEARCH_STORE_RECOVERY_PLAN: plan({ phase: 'quiesce' })
			})
		).toMatchObject({ valid: true, hold: true, plan: { phase: 'quiesce' } });
	});

	it('fails closed and names every unusable setting', () => {
		expect(readRecoveryConfiguration({})).toEqual({ valid: false, invalid: ['epoch', 'hold'] });
		expect(
			readRecoveryConfiguration({ ...valid, RESEARCH_STORE_RECOVERY_PLAN: 'not json' })
		).toEqual({ valid: false, invalid: ['plan'] });
		expect(readRecoveryConfiguration({ ...valid, RESEARCH_STORE_HOLD: 'maybe' })).toEqual({
			valid: false,
			invalid: ['hold']
		});
	});
});

describe('target matching', () => {
	const target: RecoveryPlan = { id: 'R-1', target: 'user-sub', phase: 'quiesce' };

	it('matches the named object in the expected jurisdiction only', () => {
		expect(isRecoveryTarget({ name: 'user-sub', jurisdiction: 'eu' }, target, 'eu')).toBe(true);
		expect(isRecoveryTarget({ name: 'user-sub' }, target, 'eu')).toBe(false);
		expect(isRecoveryTarget({ name: 'user-sub', jurisdiction: 'fedramp' }, target, 'eu')).toBe(
			false
		);
		expect(isRecoveryTarget({ name: 'other', jurisdiction: 'eu' }, target, 'eu')).toBe(false);
		expect(isRecoveryTarget({ name: 'USER-SUB', jurisdiction: 'eu' }, target, 'eu')).toBe(false);
		// An object addressed without a name (idFromString, newUniqueId) is never a target.
		expect(isRecoveryTarget({ jurisdiction: 'eu' }, target, 'eu')).toBe(false);
	});
});
