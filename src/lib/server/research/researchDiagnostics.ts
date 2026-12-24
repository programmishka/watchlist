import type { DiagnosticLogger } from '../diagnostics/DiagnosticLogger';

/**
 * Closed vocabulary for Research application anomalies (TASK-050). Only these
 * operation and reason values are ever logged: never review text, focus, URL,
 * user ID, email, token, payload, retry key, cursor, object ID, storage key,
 * SQL or an exception message.
 */
export type ResearchOperation =
	'getSummaries' | 'getDetail' | 'getHistory' | 'appendReview' | 'editCurrentReview';

export type ResearchAnomalyReason =
	/** The store rejected input the application had already validated. */
	| 'store_rejected_input'
	/** The mutation counter is exhausted; no further mutation is possible. */
	| 'revision_exhausted'
	/** The store answered outside its contract. */
	| 'unexpected_store_outcome'
	/** The injected server clock produced no usable instant. */
	| 'invalid_server_clock'
	/** A stored Watchlist holds more symbols than the capacity policy allows. */
	| 'membership_truncated'
	/** A stored Watchlist holds a symbol that is not a canonical symbol after normalization. */
	| 'invalid_stored_symbol';

export function reportResearchAnomaly(
	logger: DiagnosticLogger,
	operation: ResearchOperation,
	reason: ResearchAnomalyReason,
	severity: 'warn' | 'error' = 'error'
): void {
	logger[severity]('research_application_anomaly', { operation, reason });
}
