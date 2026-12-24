/**
 * Thin synchronous wrapper over the Durable Object SQL API.
 *
 * - Every external value is passed as a bound parameter, never interpolated.
 * - Every statement is fully consumed, so the cursor's `rowsRead` and
 *   `rowsWritten` are complete; an optional meter accumulates them for the
 *   measurement tests. These are the **SQL cursor counters**, not verified
 *   billing figures (TASK-048b residual limitation 1).
 * - It performs no I/O of its own besides `sql.exec`, so calling it inside
 *   `transactionSync` keeps the callback synchronous.
 */
export interface SqlMeter {
	statements: number;
	rowsRead: number;
	rowsWritten: number;
}

export function createSqlMeter(): SqlMeter {
	return { statements: 0, rowsRead: 0, rowsWritten: 0 };
}

type Row = Record<string, SqlStorageValue>;

export class SqlRunner {
	constructor(
		private readonly sql: SqlStorage,
		private readonly meter?: SqlMeter
	) {}

	all<T extends Row>(query: string, ...bindings: SqlStorageValue[]): T[] {
		const cursor = this.sql.exec<T>(query, ...bindings);
		const rows = cursor.toArray();
		this.record(cursor);
		return rows;
	}

	first<T extends Row>(query: string, ...bindings: SqlStorageValue[]): T | undefined {
		return this.all<T>(query, ...bindings)[0];
	}

	run(query: string, ...bindings: SqlStorageValue[]): void {
		const cursor = this.sql.exec(query, ...bindings);
		cursor.toArray();
		this.record(cursor);
	}

	/** Physical size in bytes (whole pages, including indexes). Reflects pending writes of an open transaction. */
	get databaseSize(): number {
		return this.sql.databaseSize;
	}

	private record(cursor: SqlStorageCursor<Row>): void {
		if (this.meter) {
			this.meter.statements += 1;
			this.meter.rowsRead += cursor.rowsRead;
			this.meter.rowsWritten += cursor.rowsWritten;
		}
	}
}

/** The storage surface the store modules need; satisfied by `DurableObjectStorage`. */
export interface StoreStorage {
	readonly sql: SqlStorage;
	transactionSync<T>(closure: () => T): T;
}
