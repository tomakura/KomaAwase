import { describe, expect, it } from 'vitest';
import { testDatabase } from '../../test/db';
import { hashToken } from './auth/token';
import { WIDGETS_MAX, claimWidget, listWidgets, readCode, staleWidgets, startPairing, unlinkWidget, widgetDays, widgetOwner } from './widget';

function world() {
	const t = testDatabase();
	t.run(`INSERT INTO users (id, email, nickname) VALUES ('u1', 'a@example.test', 'a'), ('u2', 'b@example.test', 'b')`);
	return t;
}

async function linked(t: ReturnType<typeof world>, userId = 'u1') {
	const { token, code } = await startPairing(t.db);
	expect(await claimWidget(t.db, userId, code)).toBe('ok');
	return token;
}

describe('linking a widget', () => {
	it('waits for the code, then reads for the person who typed it in', async () => {
		const t = world();
		const { token, code } = await startPairing(t.db);
		expect(code).toMatch(/^\d{8}$/);
		expect(await widgetOwner(t.db, token)).toBe('pending');
		expect(await claimWidget(t.db, 'u1', code)).toBe('ok');
		expect(await widgetOwner(t.db, token)).toEqual({ userId: 'u1' });
		// A code works once
		expect(await claimWidget(t.db, 'u2', code)).toBe('unknown');
		expect(await widgetOwner(t.db, token)).toEqual({ userId: 'u1' });
	});

	it('keeps only the hash of the token', async () => {
		const t = world();
		const { token } = await startPairing(t.db);
		expect(t.rows('SELECT id FROM widget_links')).toEqual([{ id: await hashToken(token) }]);
	});

	it('refuses a code that ran out, and an unknown token', async () => {
		const t = world();
		const { token, code } = await startPairing(t.db);
		t.run('UPDATE widget_links SET expires_at = ?', Date.now() - 1);
		expect(await claimWidget(t.db, 'u1', code)).toBe('unknown');
		expect(await widgetOwner(t.db, token)).toBeNull();
		expect(await widgetOwner(t.db, 'x'.repeat(43))).toBeNull();
	});

	it('stops at the limit, when unlinked by its owner, and for a suspended account', async () => {
		const t = world();
		const tokens = [];
		for (let i = 0; i < WIDGETS_MAX; i++) tokens.push(await linked(t));
		expect(await claimWidget(t.db, 'u1', (await startPairing(t.db)).code)).toBe('full');
		const id = await hashToken(tokens[0]);
		await unlinkWidget(t.db, 'u2', id);
		expect(await widgetOwner(t.db, tokens[0])).toEqual({ userId: 'u1' });
		await unlinkWidget(t.db, 'u1', id);
		expect(await widgetOwner(t.db, tokens[0])).toBeNull();
		expect(await listWidgets(t.db, 'u1')).toHaveLength(WIDGETS_MAX - 1);
		t.run(`UPDATE users SET suspended_at = ? WHERE id = 'u1'`, Date.now());
		expect(await widgetOwner(t.db, tokens[1])).toBeNull();
	});

	it('sweeps codes that ran out and widgets not used for 90 days', async () => {
		const t = world();
		const kept = await linked(t);
		const unused = await linked(t);
		t.run('UPDATE widget_links SET linked_at = 0 WHERE id = ?', await hashToken(unused));
		await staleWidgets(t.db, new Date());
		expect(t.rows('SELECT id FROM widget_links')).toEqual([{ id: await hashToken(kept) }]);
	});
});

describe('readCode', () => {
	it('takes spaces and full-width digits', () => {
		expect(readCode('1234 5678')).toBe('12345678');
		expect(readCode('１２３４５６７８')).toBe('12345678');
		expect(readCode('1234567')).toBeNull();
	});
});

describe('widgetDays', () => {
	// 2026-12-22 is a Tuesday
	const now = Date.parse('2026-12-22T04:20:00Z');

	it('gives the classes of today and tomorrow, and nothing private', async () => {
		const t = world();
		t.run(`INSERT INTO timetables (id, user_id, year, name) VALUES ('tt', 'u1', 2026, '2026年度')`);
		t.run(`INSERT INTO terms (id, timetable_id, name, start_date, end_date, sort_order) VALUES ('q4', 'tt', 'Q4', '2026-11-30', '2027-02-08', 0)`);
		t.run(`INSERT INTO periods (id, timetable_id, number, start_time, end_time) VALUES ('p3', 'tt', 3, '12:40', '14:10')`);
		t.run(`INSERT INTO courses (id, timetable_id, title, color, attendance_url, online_password) VALUES ('c', 'tt', '映像制作演習', 'mint', 'https://secret.example.test', 'himitsu')`);
		t.run(`INSERT INTO course_terms (course_id, term_id) VALUES ('c', 'q4')`);
		t.run(`INSERT INTO course_slots (id, course_id, weekday, period_number, span, room) VALUES ('s', 'c', 2, 3, 1, 'W02')`);
		const out = await widgetDays(t.db, 'u1', now);
		expect(out.days.map((d) => d.date)).toEqual(['2026-12-22', '2026-12-23']);
		expect(out.days[0].classes).toEqual([
			{ id: 'c', title: '映像制作演習', color: 'mint', period: 3, span: 1, start: '12:40', end: '14:10', room: 'W02', status: 'on', movedTo: null }
		]);
		expect(out.days[1].classes).toEqual([]);
		expect(JSON.stringify(out)).not.toMatch(/secret|himitsu/);
	});

	it('is empty without a timetable, and makes none', async () => {
		const t = world();
		expect((await widgetDays(t.db, 'u1', now)).periods).toEqual([]);
		expect(t.rows('SELECT id FROM timetables')).toEqual([]);
	});
});
