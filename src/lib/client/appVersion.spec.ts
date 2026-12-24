import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION_LABEL, formatAppVersion } from './appVersion';

const packageVersion = (
	JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
		version: string;
	}
).version;

describe('formatAppVersion', () => {
	it('adds exactly one v prefix', () => {
		expect(formatAppVersion('4.0.0')).toBe('v4.0.0');
	});

	it('keeps a prerelease or build suffix exactly', () => {
		expect(formatAppVersion('4.0.0-rc.1')).toBe('v4.0.0-rc.1');
		expect(formatAppVersion('4.0.0-rc.1+build.5')).toBe('v4.0.0-rc.1+build.5');
	});
});

describe('APP_VERSION_LABEL', () => {
	it('is the root package version, injected at build time, behind a single v', () => {
		expect(__APP_VERSION__).toBe(packageVersion);
		expect(APP_VERSION_LABEL).toBe(`v${packageVersion}`);
		expect(APP_VERSION_LABEL).not.toMatch(/^vv/);
	});
});
