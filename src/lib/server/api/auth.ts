import { isValidUserId } from '../persistence/UserId';
import { UnauthenticatedError } from './errors';

/**
 * Returns the trusted, server-derived user ID, or throws `UnauthenticatedError`
 * (mapped to HTTP 401). An identity that violates the user-identity policy is
 * treated exactly like a missing one, so an invalid ID can never be passed to
 * application services (defense in depth: authentication already rejects it).
 */
export function requireUserId(locals: App.Locals): string {
	const id: unknown = locals.user?.id;
	if (!isValidUserId(id)) {
		throw new UnauthenticatedError();
	}
	return id;
}
