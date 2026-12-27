import { FISCAL_PERIOD_LABELS } from '../lib/shared/fiscalPeriod';
import { REVIEW_FREQUENCIES, REVIEW_TYPES, THESIS_STATUSES } from '../lib/shared/research';
import { newGeneration } from './generation';
import { SqlRunner, type StoreStorage } from './sqlRunner';

/**
 * SQLite schema and forward-only migrations of the per-user Research object.
 * The authoritative description of every table, index and rule is the
 * "Research storage" section of ARCHITECTURE.md; scheduling rules are never
 * expressed in SQL (the shared pure functions own them), so the schema only
 * stores their inputs and their maintained results.
 *
 * Migration rules:
 *
 * - Additive and forward-only. A migration only creates objects or adds
 *   columns; there is no destructive migration.
 * - All pending migrations of one open run in **one** `transactionSync`, so a
 *   failing migration rolls back completely and leaves the version unchanged.
 * - A database whose recorded version is **newer** than this code supports is
 *   rejected, never reset or "repaired": rolling application code back does not
 *   undo a schema migration, and older code must refuse data it cannot
 *   interpret rather than overwrite it.
 * - Running the same migrations again is a no-op.
 */

export class UnsupportedSchemaVersionError extends Error {
	constructor(readonly found: number) {
		super(`Unsupported Research store schema version ${found}.`);
		this.name = 'UnsupportedSchemaVersionError';
	}
}

export class CorruptSchemaMetadataError extends Error {
	constructor() {
		super('The Research store schema metadata is unreadable.');
		this.name = 'CorruptSchemaMetadataError';
	}
}

export interface MigrationContext {
	readonly runner: SqlRunner;
	/** Source of the initial opaque generation; injectable for tests. */
	readonly generate: () => string;
}

export interface Migration {
	readonly version: number;
	readonly apply: (context: MigrationContext) => void;
}

const sqlList = (values: readonly string[]) => values.map((value) => `'${value}'`).join(', ');

// Constants from the shared domain only (no external input), so building the
// CHECK lists by interpolation is safe.
const PERIOD_CHECK = sqlList(FISCAL_PERIOD_LABELS);
const TYPE_CHECK = sqlList(REVIEW_TYPES);
const THESIS_CHECK = sqlList(THESIS_STATUSES);
const FREQUENCY_CHECK = sqlList(REVIEW_FREQUENCIES);

const MIGRATION_1_STATEMENTS = [
	// User-wide state: recovery epoch, mutation counter and the maintained
	// count of researched symbols. Exactly one row.
	`CREATE TABLE store_state (
		id INTEGER PRIMARY KEY CHECK (id = 1),
		generation TEXT NOT NULL,
		revision INTEGER NOT NULL CHECK (revision >= 0),
		symbol_count INTEGER NOT NULL CHECK (symbol_count >= 0)
	)`,
	// One row per review. (symbol, id) is the identity: a review ID is unique
	// per symbol, matching the lifecycle's duplicate rule. Domain fields keep
	// their original values (period labels as entered, the resolved
	// frequency, the plan snapshot); create/edit retry identities are kept
	// apart from them.
	`CREATE TABLE review (
		symbol TEXT NOT NULL,
		id TEXT NOT NULL,
		created_at TEXT NOT NULL,
		reviewed_at TEXT NOT NULL,
		review_type TEXT NOT NULL CHECK (review_type IN (${TYPE_CHECK})),
		reporting_year INTEGER,
		reporting_period TEXT CHECK (reporting_period IS NULL OR reporting_period IN (${PERIOD_CHECK})),
		thesis_status TEXT NOT NULL CHECK (thesis_status IN (${THESIS_CHECK})),
		review_frequency TEXT CHECK (review_frequency IS NULL OR review_frequency IN (${FREQUENCY_CHECK})),
		override_year INTEGER,
		override_period TEXT CHECK (override_period IS NULL OR override_period IN (${PERIOD_CHECK})),
		monitoring_focus TEXT,
		comment TEXT,
		source_url TEXT,
		planned_year INTEGER,
		planned_period TEXT CHECK (planned_period IS NULL OR planned_period IN (${PERIOD_CHECK})),
		logical_size INTEGER NOT NULL CHECK (logical_size > 0),
		last_modified_revision INTEGER NOT NULL CHECK (last_modified_revision >= 1),
		create_generation TEXT NOT NULL,
		create_key TEXT NOT NULL,
		create_hash TEXT NOT NULL,
		edit_generation TEXT,
		edit_key TEXT,
		edit_hash TEXT,
		PRIMARY KEY (symbol, id),
		CHECK ((reporting_year IS NULL) = (reporting_period IS NULL)),
		CHECK ((override_year IS NULL) = (override_period IS NULL)),
		CHECK ((planned_year IS NULL) = (planned_period IS NULL)),
		CHECK ((edit_generation IS NULL) = (edit_key IS NULL) AND (edit_key IS NULL) = (edit_hash IS NULL))
	) WITHOUT ROWID`,
	// History order, identical to the domain comparator
	// (reviewedAt DESC, createdAt DESC, id DESC). All three columns are ASCII,
	// so SQLite's binary collation equals the comparator's ordinal comparison.
	`CREATE INDEX review_history ON review (symbol, reviewed_at DESC, created_at DESC, id DESC)`,
	// Retry lookup. Scope: generation + symbol + operation (user = the object).
	`CREATE UNIQUE INDEX review_create_key ON review (create_generation, symbol, create_key)`,
	`CREATE UNIQUE INDEX review_edit_key ON review (edit_generation, symbol, edit_key) WHERE edit_key IS NOT NULL`,
	// Transactionally maintained summary, one row per researched symbol. It is
	// written in the same transaction as the review change from the shared
	// pure functions and is never repaired independently. It also holds the
	// maintained review counter and the correction context (IDs of the review
	// that would become current and of the anchor that would remain if the
	// current review were set aside).
	`CREATE TABLE symbol_summary (
		symbol TEXT PRIMARY KEY,
		review_count INTEGER NOT NULL CHECK (review_count >= 1),
		state_revision INTEGER NOT NULL CHECK (state_revision >= 1),
		current_review_id TEXT NOT NULL,
		thesis_status TEXT NOT NULL CHECK (thesis_status IN (${THESIS_CHECK})),
		review_frequency TEXT CHECK (review_frequency IS NULL OR review_frequency IN (${FREQUENCY_CHECK})),
		last_review_date TEXT NOT NULL,
		anchor_year INTEGER,
		anchor_period TEXT CHECK (anchor_period IS NULL OR anchor_period IN (${PERIOD_CHECK})),
		next_year INTEGER,
		next_period TEXT CHECK (next_period IS NULL OR next_period IN (${PERIOD_CHECK})),
		next_source TEXT CHECK (next_source IS NULL OR next_source IN ('automatic', 'override')),
		alternative_current_id TEXT,
		alternative_anchor_id TEXT,
		CHECK ((anchor_year IS NULL) = (anchor_period IS NULL)),
		CHECK ((next_year IS NULL) = (next_period IS NULL) AND (next_period IS NULL) = (next_source IS NULL))
	) WITHOUT ROWID`
];

export const MIGRATIONS: readonly Migration[] = [
	{
		version: 1,
		apply: ({ runner, generate }) => {
			for (const statement of MIGRATION_1_STATEMENTS) {
				runner.run(statement);
			}
			runner.run(
				'INSERT INTO store_state (id, generation, revision, symbol_count) VALUES (1, ?, 0, 0)',
				generate()
			);
		}
	},
	{
		// Event-driven reassessment triggers, one nullable column (no table rewrite).
		// Source link was retired from the domain at the same time, but its
		// `source_url` column stays: dropping it would destroy legacy values, and
		// those values still count towards each row's stored logical size.
		version: 2,
		apply: ({ runner }) => {
			runner.run('ALTER TABLE review ADD COLUMN reassessment_triggers TEXT');
		}
	}
];

export const CURRENT_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

function readSchemaVersion(runner: SqlRunner): number {
	const row = runner.first<{ value: string }>(
		`SELECT value FROM meta WHERE key = 'schema_version'`
	);
	if (row === undefined) {
		return 0;
	}
	if (!/^[1-9][0-9]{0,8}$/.test(row.value)) {
		throw new CorruptSchemaMetadataError();
	}
	return Number(row.value);
}

/**
 * Brings the database to the newest known schema, idempotently. Safe to call
 * on every object start. Returns the version found before migrating.
 */
export function ensureSchema(
	storage: StoreStorage,
	migrations: readonly Migration[] = MIGRATIONS,
	generate: () => string = newGeneration
): number {
	return storage.transactionSync(() => {
		const runner = new SqlRunner(storage.sql);
		runner.run(
			'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID'
		);
		const found = readSchemaVersion(runner);
		const supported = migrations[migrations.length - 1]?.version ?? 0;
		if (found > supported) {
			throw new UnsupportedSchemaVersionError(found);
		}
		for (const migration of migrations) {
			if (migration.version <= found) {
				continue;
			}
			migration.apply({ runner, generate });
			runner.run(
				`INSERT INTO meta (key, value) VALUES ('schema_version', ?)
				 ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
				String(migration.version)
			);
		}
		return found;
	});
}
