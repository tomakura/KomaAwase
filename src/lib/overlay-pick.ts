// Choosing whom to lay over (the sheet of the overlay): people one by one, or a group at once.
import { OVERLAY_MAX } from './overlay';

/** How much of a group is chosen */
export function groupState(chosen: string[], memberIds: string[]): 'all' | 'some' | 'none' {
	const n = memberIds.filter((id) => chosen.includes(id)).length;
	return !n ? 'none' : n === memberIds.length ? 'all' : 'some';
}

/** Adds or takes out one person; null when there is no room for another */
export function togglePerson(chosen: string[], id: string): string[] | null {
	if (chosen.includes(id)) return chosen.filter((x) => x !== id);
	return chosen.length < OVERLAY_MAX ? [...chosen, id] : null;
}

/**
 * Adds the rest of a group, or takes it out when all of it is chosen; null when the rest doesn't
 * fit (nobody is left out without being told: the members are chosen one by one instead).
 */
export function toggleGroup(chosen: string[], memberIds: string[]): string[] | null {
	if (groupState(chosen, memberIds) === 'all') return chosen.filter((id) => !memberIds.includes(id));
	const next = [...new Set([...chosen, ...memberIds])];
	return next.length <= OVERLAY_MAX ? next : null;
}
