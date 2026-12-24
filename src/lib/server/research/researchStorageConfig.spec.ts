import { describe, expect, it } from 'vitest';
import { InvalidUserIdError, MAX_USER_ID_UTF8_BYTES } from '../persistence/UserId';
import {
	createResearchObjectResolver,
	LOCAL_ONLY_DEFAULT_NAMESPACE,
	ResearchStorageConfigurationError,
	resolveResearchStorageMode,
	type ResearchObjectNamespace,
	type ResearchStorageEnvironment
} from './researchStorageConfig';
import type { ResearchStoreOperations } from './researchStoreContract';

type Stub = ResearchStoreOperations & { readonly label: string };

/** A fake namespace that records every call, so tests can prove which namespace an identity went through. */
function fakeNamespace(label: string, calls: string[]): ResearchObjectNamespace<Stub> {
	return {
		idFromName: (name: string) => {
			calls.push(`${label}.idFromName(${JSON.stringify(name)})`);
			return { toString: () => `${label}:${name}`, equals: () => false } as DurableObjectId;
		},
		get: (id: DurableObjectId) => {
			calls.push(`${label}.get(${id.toString()})`);
			return { label: `${label}:${id.toString()}` } as unknown as Stub;
		},
		jurisdiction: (jurisdiction: 'eu') => {
			calls.push(`${label}.jurisdiction(${jurisdiction})`);
			return fakeNamespace(`${label}/eu`, calls);
		}
	};
}

function environment(jurisdiction: unknown, calls: string[]): ResearchStorageEnvironment<Stub> {
	return {
		RESEARCH_STORE: fakeNamespace('default', calls),
		RESEARCH_STORE_JURISDICTION: jurisdiction as string
	};
}

describe('storage mode', () => {
	it('selects the EU jurisdiction only for the exact configured value "eu"', () => {
		expect(resolveResearchStorageMode('eu', false)).toBe('eu');
	});

	it.each([
		undefined,
		null,
		'',
		'EU',
		'Eu',
		' eu',
		'eu ',
		'us',
		'fedramp',
		'none',
		'local',
		'true',
		1,
		{}
	])('fails closed for the deployed value %j', (value) => {
		expect(() => resolveResearchStorageMode(value, false)).toThrow(
			ResearchStorageConfigurationError
		);
	});

	it('allows the default namespace only through the two explicit local paths', () => {
		expect(resolveResearchStorageMode(LOCAL_ONLY_DEFAULT_NAMESPACE, false)).toBe(
			'local-default-namespace'
		);
		expect(resolveResearchStorageMode(undefined, true)).toBe('local-default-namespace');
		expect(resolveResearchStorageMode('eu', true)).toBe('local-default-namespace');
		expect(() =>
			resolveResearchStorageMode(LOCAL_ONLY_DEFAULT_NAMESPACE.toLowerCase(), false)
		).toThrow(ResearchStorageConfigurationError);
	});

	it('reports a bounded reason and never the configured value', () => {
		try {
			resolveResearchStorageMode('super-secret-value', false);
			expect.unreachable();
		} catch (error) {
			expect(error).toBeInstanceOf(ResearchStorageConfigurationError);
			expect((error as Error).message).not.toContain('super-secret-value');
			expect((error as ResearchStorageConfigurationError).reason).toBe('invalid-jurisdiction');
		}
	});
});

describe('production factory', () => {
	it('refuses the default namespace: every deployed identity goes through jurisdiction("eu")', () => {
		const calls: string[] = [];
		const resolver = createResearchObjectResolver(environment('eu', calls), {
			developmentBuild: false
		});
		expect(calls).toEqual([]); // configuration is checked before any namespace is used
		const stub = resolver.objectFor('user-1');
		expect(calls).toEqual([
			'default.jurisdiction(eu)',
			'default/eu.idFromName("user-1")',
			'default/eu.get(default/eu:user-1)'
		]);
		expect((stub as Stub).label).toBe('default/eu:default/eu:user-1');
		expect(calls.some((call) => call.startsWith('default.idFromName'))).toBe(false);
		expect(calls.some((call) => call.startsWith('default.get'))).toBe(false);
	});

	it.each([undefined, '', 'EU', 'us', 'none', 'LOCAL'])(
		'never touches a namespace when the jurisdiction is %j',
		(value) => {
			const calls: string[] = [];
			expect(() =>
				createResearchObjectResolver(environment(value, calls), { developmentBuild: false })
			).toThrow(ResearchStorageConfigurationError);
			expect(calls).toEqual([]);
		}
	);

	it('fails closed without the binding or without any environment', () => {
		for (const env of [undefined, {}, { RESEARCH_STORE_JURISDICTION: 'eu' }]) {
			expect(() =>
				createResearchObjectResolver(env as ResearchStorageEnvironment<Stub>, {
					developmentBuild: false
				})
			).toThrow(ResearchStorageConfigurationError);
		}
	});

	it('preserves the identity exactly: no trimming, case folding, normalization, truncation or hashing', () => {
		const exact = [
			'abc',
			'Abc',
			' abc',
			'abc ',
			'a b',
			'å', // precomposed
			'å', // decomposed: a different identity
			'😀-user',
			'a'.repeat(MAX_USER_ID_UTF8_BYTES),
			'ü'.repeat(Math.floor(MAX_USER_ID_UTF8_BYTES / 2))
		];
		const calls: string[] = [];
		const resolver = createResearchObjectResolver(environment('eu', calls), {
			developmentBuild: false
		});
		for (const id of exact) {
			calls.length = 0;
			resolver.objectFor(id);
			expect(calls[1]).toBe(`default/eu.idFromName(${JSON.stringify(id)})`);
		}
	});

	it('rejects an unusable identity before any namespace call', () => {
		const calls: string[] = [];
		const resolver = createResearchObjectResolver(environment('eu', calls), {
			developmentBuild: false
		});
		for (const bad of [
			'',
			'   ',
			'\t',
			'a'.repeat(MAX_USER_ID_UTF8_BYTES + 1),
			'lone\ud800surrogate',
			undefined,
			7
		]) {
			expect(() => resolver.objectFor(bad as string)).toThrow(InvalidUserIdError);
		}
		expect(calls).toEqual([]);
	});
});

describe('local default namespace', () => {
	it('uses the default namespace only when a local path is explicitly selected', () => {
		for (const [value, development] of [
			[LOCAL_ONLY_DEFAULT_NAMESPACE, false],
			['eu', true],
			[undefined, true]
		] as const) {
			const calls: string[] = [];
			createResearchObjectResolver(environment(value, calls), {
				developmentBuild: development
			}).objectFor('local-user');
			expect(calls).toEqual([
				'default.idFromName("local-user")',
				'default.get(default:local-user)'
			]);
		}
	});

	it('still validates the identity', () => {
		const resolver = createResearchObjectResolver(environment(undefined, []), {
			developmentBuild: true
		});
		expect(() => resolver.objectFor('')).toThrow(InvalidUserIdError);
	});
});
