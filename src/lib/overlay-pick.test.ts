import { describe, expect, it } from 'vitest';
import { OVERLAY_MAX } from './overlay';
import { groupState, toggleGroup, togglePerson } from './overlay-pick';

const people = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `u${from + i}`);

describe('choosing whom to lay over', () => {
	it('adds and takes out one person', () => {
		expect(togglePerson(['a'], 'b')).toEqual(['a', 'b']);
		expect(togglePerson(['a', 'b'], 'a')).toEqual(['b']);
	});

	it('has room for a set number, and still takes people out when full', () => {
		const full = people(OVERLAY_MAX);
		expect(togglePerson(full, 'x')).toBeNull();
		expect(togglePerson(full, 'u0')).toHaveLength(OVERLAY_MAX - 1);
	});

	it('adds the rest of a group, then takes all of it out', () => {
		expect(groupState(['a'], ['a', 'b'])).toBe('some');
		const all = toggleGroup(['x', 'a'], ['a', 'b'])!;
		expect(all).toEqual(['x', 'a', 'b']);
		expect(groupState(all, ['a', 'b'])).toBe('all');
		expect(toggleGroup(all, ['a', 'b'])).toEqual(['x']);
	});

	it('adds nobody from a group that does not fit', () => {
		expect(toggleGroup([], people(OVERLAY_MAX))).toHaveLength(OVERLAY_MAX);
		expect(toggleGroup([], people(OVERLAY_MAX + 1))).toBeNull();
		// Those already chosen don't count twice
		expect(toggleGroup(people(15), people(10, 10))).toHaveLength(OVERLAY_MAX);
		expect(toggleGroup(people(15), people(11, 10))).toBeNull();
	});

	it('is none for a group with nobody to show', () => {
		expect(groupState(['a'], [])).toBe('none');
	});
});
