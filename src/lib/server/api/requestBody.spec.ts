import { describe, expect, it } from 'vitest';
import { InvalidRequestError, PayloadTooLargeError } from './errors';
import {
	MAX_JSON_REQUEST_BODY_BYTES,
	MAX_RESEARCH_REQUEST_BODY_BYTES,
	parseJsonBody,
	readBoundedRequestBytes,
	requireNumberField,
	requireStringField
} from './requestBody';

function requestWithBody(body: string, headers?: Record<string, string>): Request {
	return new Request('https://example.test', { method: 'POST', body, headers });
}

describe('parseJsonBody', () => {
	it('parses a valid JSON body', async () => {
		const request = new Request('https://example.test', {
			method: 'POST',
			body: JSON.stringify({ name: 'Dividend' })
		});

		expect(await parseJsonBody(request)).toEqual({ name: 'Dividend' });
	});

	it('throws InvalidRequestError for malformed JSON below the limit', async () => {
		const request = new Request('https://example.test', {
			method: 'POST',
			body: '{ not valid json'
		});

		await expect(parseJsonBody(request)).rejects.toThrow(InvalidRequestError);
	});

	it('throws InvalidRequestError for an empty body', async () => {
		const request = requestWithBody('');

		await expect(parseJsonBody(request)).rejects.toThrow(InvalidRequestError);
	});

	it('throws PayloadTooLargeError, not InvalidRequestError, for an oversized malformed body', async () => {
		const oversizedMalformed = '{' + 'x'.repeat(MAX_JSON_REQUEST_BODY_BYTES + 1);
		const request = requestWithBody(oversizedMalformed);

		await expect(parseJsonBody(request)).rejects.toThrow(PayloadTooLargeError);
	});

	it('parses a valid JSON body containing multi-byte UTF-8 characters', async () => {
		const request = requestWithBody(JSON.stringify({ name: '漢字Ä€' }));

		expect(await parseJsonBody(request)).toEqual({ name: '漢字Ä€' });
	});
});

describe('readBoundedRequestBytes', () => {
	const MAX = MAX_JSON_REQUEST_BODY_BYTES;

	function bytesOf(text: string): number {
		return new TextEncoder().encode(text).byteLength;
	}

	it('accepts a body below the limit', async () => {
		const body = 'a'.repeat(MAX - 1);
		const bytes = await readBoundedRequestBytes(requestWithBody(body), MAX);

		expect(bytes.byteLength).toBe(bytesOf(body));
	});

	it('accepts a body of exactly the limit', async () => {
		const body = 'a'.repeat(MAX);
		const bytes = await readBoundedRequestBytes(requestWithBody(body), MAX);

		expect(bytes.byteLength).toBe(MAX);
	});

	it('rejects a body of limit + 1 byte', async () => {
		const body = 'a'.repeat(MAX + 1);

		await expect(readBoundedRequestBytes(requestWithBody(body), MAX)).rejects.toThrow(
			PayloadTooLargeError
		);
	});

	it('rejects immediately from Content-Length above the limit, without reading the body', async () => {
		const source: Pick<Request, 'headers' | 'body'> = {
			headers: new Headers({ 'content-length': String(MAX + 1) }),
			get body(): never {
				throw new Error('body must not be accessed when Content-Length exceeds the limit');
			}
		};

		await expect(readBoundedRequestBytes(source, MAX)).rejects.toThrow(PayloadTooLargeError);
	});

	it('does not trust a Content-Length equal to the limit; still bounds the actual body', async () => {
		// The actual body exceeds the declared header value, proving the header
		// alone never grants a pass — the streaming byte count is authoritative.
		const request = requestWithBody('a'.repeat(MAX + 1), { 'content-length': String(MAX) });

		await expect(readBoundedRequestBytes(request, MAX)).rejects.toThrow(PayloadTooLargeError);
	});

	it('rejects an oversized body with no usable Content-Length via streaming byte counting', async () => {
		const request = requestWithBody('a'.repeat(MAX + 1));

		expect(request.headers.get('content-length')).toBeNull();
		await expect(readBoundedRequestBytes(request, MAX)).rejects.toThrow(PayloadTooLargeError);
	});

	it('rejects an oversized body despite a malformed Content-Length header', async () => {
		const request = requestWithBody('a'.repeat(MAX + 1), { 'content-length': 'not-a-number' });

		await expect(readBoundedRequestBytes(request, MAX)).rejects.toThrow(PayloadTooLargeError);
	});

	it('rejects an oversized body despite a misleadingly small declared Content-Length', async () => {
		const request = requestWithBody('a'.repeat(MAX + 1), { 'content-length': '5' });

		await expect(readBoundedRequestBytes(request, MAX)).rejects.toThrow(PayloadTooLargeError);
	});

	it('counts UTF-8 bytes rather than JavaScript string characters', async () => {
		// Each '漢' is one UTF-16 code unit/JS character but 3 UTF-8 bytes.
		const oneCharBelowByteLimit = '漢'.repeat(Math.floor((MAX - 1) / 3));
		expect(oneCharBelowByteLimit.length).toBeLessThan(bytesOf(oneCharBelowByteLimit));
		expect(bytesOf(oneCharBelowByteLimit)).toBeLessThanOrEqual(MAX);

		const acceptedBytes = await readBoundedRequestBytes(
			requestWithBody(oneCharBelowByteLimit),
			MAX
		);
		expect(acceptedBytes.byteLength).toBe(bytesOf(oneCharBelowByteLimit));

		const overLimitByCharCountAlone = '漢'.repeat(Math.floor(MAX / 3) + 1);
		expect(bytesOf(overLimitByCharCountAlone)).toBeGreaterThan(MAX);
		await expect(
			readBoundedRequestBytes(requestWithBody(overLimitByCharCountAlone), MAX)
		).rejects.toThrow(PayloadTooLargeError);
	});
});

describe('requireStringField', () => {
	it('returns the string value when present', () => {
		expect(requireStringField({ name: 'Dividend' }, 'name')).toBe('Dividend');
	});

	it.each([
		['missing field', {}],
		['non-string field', { name: 42 }],
		['non-object body', 'not-an-object'],
		['null body', null]
	])('throws InvalidRequestError for %s', (_label, body) => {
		expect(() => requireStringField(body, 'name')).toThrow(InvalidRequestError);
	});

	it('does not silently coerce a numeric-looking string field', () => {
		expect(requireStringField({ name: '42' }, 'name')).toBe('42');
	});
});

describe('requireNumberField', () => {
	it('returns the numeric value when present', () => {
		expect(requireNumberField({ targetPrice: 200.5 }, 'targetPrice')).toBe(200.5);
	});

	it.each([
		['missing field', {}],
		['string field', { targetPrice: '200.5' }],
		['non-object body', 'not-an-object'],
		['null body', null]
	])('throws InvalidRequestError for %s', (_label, body) => {
		expect(() => requireNumberField(body, 'targetPrice')).toThrow(InvalidRequestError);
	});

	it('does not silently coerce a numeric string into a number', () => {
		expect(() => requireNumberField({ targetPrice: '200.5' }, 'targetPrice')).toThrow(
			InvalidRequestError
		);
	});
});

/** A body of exactly `bytes` UTF-8 bytes that is valid JSON: `{"pad":"xxx…"}`. */
function jsonBodyOfBytes(bytes: number): string {
	const overhead = new TextEncoder().encode('{"pad":""}').byteLength;
	return `{"pad":"${'x'.repeat(bytes - overhead)}"}`;
}

function streamedRequest(chunks: Uint8Array[], headers?: Record<string, string>): Request {
	let index = 0;
	const stream = new ReadableStream<Uint8Array>({
		pull(controller) {
			if (index < chunks.length) {
				controller.enqueue(chunks[index++]);
			} else {
				controller.close();
			}
		}
	});
	return new Request('https://example.test', {
		method: 'POST',
		body: stream,
		headers,
		// @ts-expect-error `duplex` is required for streamed bodies and absent from the DOM typings.
		duplex: 'half'
	});
}

describe('request-body limits are explicit per call (TASK-050)', () => {
	it('keeps the default at 4,096 bytes and the Research limit at 8,192 bytes', () => {
		expect(MAX_JSON_REQUEST_BODY_BYTES).toBe(4096);
		expect(MAX_RESEARCH_REQUEST_BODY_BYTES).toBe(8192);
	});

	it('default behaviour is unchanged: 4,096 accepted, 4,097 rejected', async () => {
		const accepted = jsonBodyOfBytes(4096);
		expect(new TextEncoder().encode(accepted).byteLength).toBe(4096);
		expect(await parseJsonBody(requestWithBody(accepted))).toEqual({ pad: expect.any(String) });
		await expect(parseJsonBody(requestWithBody(jsonBodyOfBytes(4097)))).rejects.toThrow(
			PayloadTooLargeError
		);
	});

	it('a body larger than 4 KiB is rejected by default but accepted with the Research limit', async () => {
		const body = jsonBodyOfBytes(5000);
		await expect(parseJsonBody(requestWithBody(body))).rejects.toThrow(PayloadTooLargeError);
		expect(await parseJsonBody(requestWithBody(body), MAX_RESEARCH_REQUEST_BODY_BYTES)).toEqual({
			pad: expect.any(String)
		});
	});

	it('Research limit: exactly 8,192 bytes is accepted and 8,193 is rejected', async () => {
		const exact = jsonBodyOfBytes(8192);
		expect(new TextEncoder().encode(exact).byteLength).toBe(8192);
		expect(await parseJsonBody(requestWithBody(exact), MAX_RESEARCH_REQUEST_BODY_BYTES)).toEqual({
			pad: expect.any(String)
		});
		await expect(
			parseJsonBody(requestWithBody(jsonBodyOfBytes(8193)), MAX_RESEARCH_REQUEST_BODY_BYTES)
		).rejects.toThrow(PayloadTooLargeError);
	});

	it('Research limit counts UTF-8 bytes, not characters (multibyte padding)', async () => {
		// '€' is 3 bytes; the character count stays far below 8,192 while the byte count exceeds it.
		const overhead = new TextEncoder().encode('{"pad":""}').byteLength;
		const fits = `{"pad":"${'€'.repeat(Math.floor((8192 - overhead) / 3))}"}`;
		const exceeds = `{"pad":"${'€'.repeat(Math.floor((8192 - overhead) / 3) + 1)}"}`;
		expect(new TextEncoder().encode(fits).byteLength).toBeLessThanOrEqual(8192);
		expect(new TextEncoder().encode(exceeds).byteLength).toBeGreaterThan(8192);
		expect(exceeds.length).toBeLessThan(8192);
		await parseJsonBody(requestWithBody(fits), MAX_RESEARCH_REQUEST_BODY_BYTES);
		await expect(
			parseJsonBody(requestWithBody(exceeds), MAX_RESEARCH_REQUEST_BODY_BYTES)
		).rejects.toThrow(PayloadTooLargeError);
	});

	it('Research limit: a declared Content-Length above it is rejected without touching the body', async () => {
		const source = {
			headers: new Headers({ 'content-length': '8193' }),
			get body(): never {
				throw new Error('body must not be read');
			}
		} as unknown as Request;
		await expect(parseJsonBody(source, MAX_RESEARCH_REQUEST_BODY_BYTES)).rejects.toThrow(
			PayloadTooLargeError
		);
	});

	it('Research limit: a misleading small Content-Length cannot admit an oversized body', async () => {
		for (const declared of ['1', '8192', 'abc', '-5', '8192.5', '']) {
			await expect(
				parseJsonBody(
					requestWithBody(jsonBodyOfBytes(8193), { 'content-length': declared }),
					MAX_RESEARCH_REQUEST_BODY_BYTES
				)
			).rejects.toThrow(PayloadTooLargeError);
		}
	});

	it('Research limit: a misleading large Content-Length is rejected up front even for a tiny body', async () => {
		const request = requestWithBody('{}', { 'content-length': '8193' });
		await expect(parseJsonBody(request, MAX_RESEARCH_REQUEST_BODY_BYTES)).rejects.toThrow(
			PayloadTooLargeError
		);
	});

	it('Research limit: an absent Content-Length is bounded by the streamed byte count', async () => {
		const bytes = new TextEncoder().encode(jsonBodyOfBytes(8193));
		const chunks = [bytes.slice(0, 3000), bytes.slice(3000, 6000), bytes.slice(6000)];
		const request = streamedRequest(chunks);
		expect(request.headers.get('content-length')).toBeNull();
		await expect(parseJsonBody(request, MAX_RESEARCH_REQUEST_BODY_BYTES)).rejects.toThrow(
			PayloadTooLargeError
		);
	});

	it('Research limit: a streamed body of exactly 8,192 bytes split across chunks is accepted', async () => {
		const bytes = new TextEncoder().encode(jsonBodyOfBytes(8192));
		const request = streamedRequest([bytes.slice(0, 1), bytes.slice(1, 4097), bytes.slice(4097)]);
		expect(await parseJsonBody(request, MAX_RESEARCH_REQUEST_BODY_BYTES)).toEqual({
			pad: expect.any(String)
		});
	});

	it('Research limit: the stream is cancelled as soon as the limit is exceeded', async () => {
		let pulled = 0;
		let cancelled = false;
		const chunk = new Uint8Array(4096).fill(120);
		const stream = new ReadableStream<Uint8Array>({
			pull(controller) {
				pulled++;
				controller.enqueue(chunk);
			},
			cancel() {
				cancelled = true;
			}
		});
		const request = new Request('https://example.test', {
			method: 'POST',
			body: stream,
			// @ts-expect-error `duplex` is required for streamed bodies and absent from the DOM typings.
			duplex: 'half'
		});
		await expect(parseJsonBody(request, MAX_RESEARCH_REQUEST_BODY_BYTES)).rejects.toThrow(
			PayloadTooLargeError
		);
		expect(cancelled).toBe(true);
		expect(pulled).toBeLessThan(10);
	});

	it('within the Research limit, malformed or empty JSON is a 400-class error, not a size error', async () => {
		await expect(
			parseJsonBody(requestWithBody('{ nope'), MAX_RESEARCH_REQUEST_BODY_BYTES)
		).rejects.toThrow(InvalidRequestError);
		await expect(
			parseJsonBody(requestWithBody(''), MAX_RESEARCH_REQUEST_BODY_BYTES)
		).rejects.toThrow(InvalidRequestError);
	});
});
