import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { PushPart } from './push-queue';
import { reminderTimes, sendDueReminders, type D1Like } from './reminders';

// The real schema: every migration, in order, on an in-memory SQLite
function database() {
	const db = new DatabaseSync(':memory:');
	const dir = new URL('../../../drizzle/', import.meta.url);
	for (const file of readdirSync(dir).filter((f: string) => f.endsWith('.sql')).sort()) {
		for (const statement of readFileSync(new URL(file, dir), 'utf8').split('--> statement-breakpoint')) {
			if (statement.trim()) db.exec(statement);
		}
	}
	return db;
}

const d1 = (db: DatabaseSync): D1Like => ({
	prepare: (sql) => ({
		bind: (...values) => ({
			all: async <T>() => ({ results: db.prepare(sql).all(...(values as never[])) as T[] }),
			run: async () => db.prepare(sql).run(...(values as never[]))
		})
	})
});

// Tuesday 2026-09-29, 12:30 in Japan
const at = (h: number, m: number, day = 29, month = 9) => Date.UTC(2026, month - 1, day, h - 9, m);
const TUESDAY_1230 = at(12, 30);

type Options = { week?: string; span?: number; termStart?: string; termEnd?: string; leads?: number[]; archived?: number; year?: number };

// One person with a Tuesday 3rd-period class (12:40) in a term running 9/24 to 11/25, on one phone
function world(o: Options = {}) {
	const db = database();
	const run = (sql: string, ...values: unknown[]) => db.prepare(sql).run(...(values as never[]));
	run(`INSERT INTO users (id, email, nickname) VALUES ('u1', 'a@example.test', 'てすと'), ('u2', 'b@example.test', 'ゆうと')`);
	run(`INSERT INTO timetables (id, user_id, year, name, archived) VALUES ('t1', 'u1', ?, '2026年度', ?)`, o.year ?? 2026, o.archived ?? 0);
	run(`INSERT INTO periods (id, timetable_id, number, start_time, end_time) VALUES
		('p1', 't1', 1, '08:40', '10:10'), ('p3', 't1', 3, '12:40', '14:10'), ('p4', 't1', 4, '14:20', '15:50'), ('p5', 't1', 5, '16:00', '17:30')`);
	run(`INSERT INTO terms (id, timetable_id, name, start_date, end_date, sort_order) VALUES ('q3', 't1', 'Q3', ?, ?, 3)`, o.termStart ?? '2026-09-24', o.termEnd ?? '2026-11-25');
	run(`INSERT INTO courses (id, timetable_id, title) VALUES ('c1', 't1', 'サンプル演習 II')`);
	run(`INSERT INTO course_terms (course_id, term_id) VALUES ('c1', 'q3')`);
	run(`INSERT INTO course_slots (id, course_id, weekday, period_number, span, week_pattern, room) VALUES ('s1', 'c1', 2, 3, ?, ?, 'E10')`, o.span ?? 1, o.week ?? 'every');
	run(`INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth) VALUES ('d1', 'u1', 'https://push.example.test/1', 'k1', 'a1')`);
	for (const minutes of o.leads ?? [10]) run(`INSERT INTO class_reminders (user_id, minutes) VALUES ('u1', ?)`, minutes);
	return { db, run };
}

type Sent = { endpoint: string; message: { title: string; body?: string; url: string; open?: string; tag?: string } };

async function fire(w: ReturnType<typeof world>, time: number, result: 'sent' | 'gone' | 'failed' | Error = 'sent') {
	const sent: Sent[] = [];
	const count = await sendDueReminders(
		{ DB: d1(w.db), VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' },
		time,
		async (subscription, message) => {
			sent.push({ endpoint: subscription.endpoint, message: message as Sent['message'] });
			if (result instanceof Error) throw result;
			return result;
		}
	);
	return { sent, count };
}

describe('sendDueReminders', () => {
	it('sends a class the chosen number of minutes before it starts', async () => {
		const { sent, count } = await fire(world(), TUESDAY_1230);
		expect(count).toBe(1);
		expect(sent).toEqual([
			{
				endpoint: 'https://push.example.test/1',
				message: { title: '3限 サンプル演習 II が10分後に始まります', body: '12:40開始 · E10', url: '/courses/c1', tag: 'class-s1-2026-09-29-10' }
			}
		]);
	});

	it('sends only in the minute that is that long before, not a minute earlier or later', async () => {
		const w = world();
		expect((await fire(w, at(12, 29))).count).toBe(0);
		expect((await fire(w, at(12, 31))).count).toBe(0);
		expect((await fire(w, at(12, 30))).count).toBe(1);
	});

	it('makes only the small lookup in a minute when no class is that long away', async () => {
		const w = world();
		const queries: string[] = [];
		const db = d1(w.db);
		const env = { DB: { prepare: (sql: string) => (queries.push(sql), db.prepare(sql)) }, VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' };
		expect(await sendDueReminders(env, at(12, 29), async () => 'sent')).toBe(0);
		expect(queries).toHaveLength(1);
		expect(queries[0]).toContain('DISTINCT');
	});

	it('takes the times kept by the clock, and reads nothing when the minute is not one of them', async () => {
		const w = world();
		const queries: string[] = [];
		const db = d1(w.db);
		const env = { DB: { prepare: (sql: string) => (queries.push(sql), db.prepare(sql)) }, VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' };
		const times = async () => new Set([12 * 60 + 30]);
		expect(await sendDueReminders(env, at(12, 29), async () => 'sent', { times })).toBe(0);
		expect(queries).toHaveLength(0);
		expect(await sendDueReminders(env, at(12, 30), async () => 'sent', { times })).toBe(1);
	});

	it('finds the minutes of each chosen time before each period', async () => {
		const w = world({ leads: [10, 30] });
		expect([...(await reminderTimes(d1(w.db), 2026))].sort((a, b) => a - b)).toEqual(
			[8 * 60 + 10, 8 * 60 + 30, 12 * 60 + 10, 12 * 60 + 30, 13 * 60 + 50, 14 * 60 + 10, 15 * 60 + 30, 15 * 60 + 50]
		);
		expect((await reminderTimes(d1(w.db), 2027)).size).toBe(0);
	});

	it('sends each chosen time in its own minute', async () => {
		const w = world({ leads: [10, 30, 120] });
		const titles = async (t: number) => (await fire(w, t)).sent.map((s) => s.message.title);
		expect(await titles(at(10, 40))).toEqual(['3限 サンプル演習 II が2時間後に始まります']);
		expect(await titles(at(12, 10))).toEqual(['3限 サンプル演習 II が30分後に始まります']);
		expect(await titles(at(12, 30))).toEqual(['3限 サンプル演習 II が10分後に始まります']);
	});

	it('reads a start time written without the 0 in front', async () => {
		const w = world();
		w.run(`UPDATE periods SET start_time = '9:40' WHERE id = 'p1'`);
		w.run(`INSERT INTO course_slots (id, course_id, weekday, period_number, span) VALUES ('s0', 'c1', 2, 1, 1)`);
		expect((await fire(w, at(9, 30))).sent.map((s) => s.message.body)).toEqual(['9:40開始']);
	});

	it('sends a class with an attendance link as it starts, opening the link, without any times chosen', async () => {
		const w = world({ leads: [], span: 2 });
		w.run(`UPDATE courses SET attendance_url = 'https://attend.example.test/x'`);
		expect([...(await reminderTimes(d1(w.db), 2026))]).toContain(12 * 60 + 40);
		const { sent } = await fire(w, at(12, 40));
		expect(sent.map((s) => s.message)).toEqual([
			{ title: '3限 サンプル演習 II が始まります', body: 'タップしてスマホ出席', url: '/courses/c1', open: 'https://attend.example.test/x', tag: 'attend-s1-2026-09-29' }
		]);
		// Once a class, not again at its second period
		expect((await fire(w, at(14, 20))).count).toBe(0);
	});

	it('sends the attendance one in place of the plain one at the start, and none when turned off', async () => {
		const w = world({ leads: [0] });
		w.run(`UPDATE courses SET attendance_url = 'https://attend.example.test/x'`);
		expect((await fire(w, at(12, 40))).sent.map((s) => s.message.body)).toEqual(['タップしてスマホ出席']);
		w.run(`UPDATE users SET notify = '{"attendance":false}' WHERE id = 'u1'`);
		expect((await fire(w, at(12, 40))).sent.map((s) => s.message.body)).toEqual(['12:40開始 · E10']);
	});

	it('sends nothing on another day of the week', async () => {
		expect((await fire(world(), at(12, 30, 30))).count).toBe(0);
	});

	it('sends nothing outside the term, and every week when the term has no dates', async () => {
		expect((await fire(world({ termEnd: '2026-09-28' }), TUESDAY_1230)).count).toBe(0);
		expect((await fire(world({ termStart: '2026-09-30' }), TUESDAY_1230)).count).toBe(0);
		const w = world();
		w.run(`UPDATE terms SET start_date = NULL, end_date = NULL`);
		expect((await fire(w, TUESDAY_1230)).count).toBe(1);
	});

	it('sends odd-week classes in odd weeks only, counting from the week the term starts in', async () => {
		// The term starts Thursday 9/24, so 9/21 to 9/27 is week 1 and Tuesday 9/29 is in week 2
		expect((await fire(world({ week: 'odd' }), TUESDAY_1230)).count).toBe(0);
		expect((await fire(world({ week: 'even' }), TUESDAY_1230)).count).toBe(1);
		expect((await fire(world({ week: 'odd' }), at(12, 30, 6, 10))).count).toBe(1);
	});

	it('leaves out a class that is cancelled that day, and not one cancelled another day', async () => {
		const w = world();
		w.run(`INSERT INTO course_notes (id, course_id, kind, date) VALUES ('n1', 'c1', 'cancel', '2026-10-06'), ('n2', 'c1', 'memo', '2026-09-29')`);
		expect((await fire(w, TUESDAY_1230)).count).toBe(1);
		w.run(`INSERT INTO course_notes (id, course_id, kind, date) VALUES ('n3', 'c1', 'cancel', '2026-09-29')`);
		expect((await fire(w, TUESDAY_1230)).count).toBe(0);
	});

	it('uses this year’s timetable that is not in the past', async () => {
		expect((await fire(world({ archived: 1 }), TUESDAY_1230)).count).toBe(0);
		expect((await fire(world({ year: 2025 }), TUESDAY_1230)).count).toBe(0);
	});

	it('sends a double class before each of its periods, but not while the first is still on', async () => {
		const w = world({ span: 2 });
		const titles = async (t: number) => (await fire(w, t)).sent.map((s) => s.message.title);
		expect(await titles(at(12, 30))).toEqual(['3限 サンプル演習 II が10分後に始まります']);
		// The second period starts at 14:20, after a break from 14:10
		expect(await titles(at(14, 10))).toEqual(['4限（2コマ目） サンプル演習 II が10分後に始まります']);
		expect(await titles(at(14, 0))).toEqual([]);
		// 30 minutes before 14:20 falls in the first period
		const early = world({ span: 2, leads: [30] });
		expect((await fire(early, at(13, 50))).count).toBe(0);
		expect((await fire(early, at(12, 10))).count).toBe(1);
	});

	it('sends at the start too, when 0 is chosen', async () => {
		const w = world({ span: 2, leads: [0] });
		expect((await fire(w, at(12, 40))).sent.map((s) => s.message.title)).toEqual(['3限 サンプル演習 II が始まります']);
		expect((await fire(w, at(14, 20))).sent.map((s) => s.message.title)).toEqual(['4限（2コマ目） サンプル演習 II が始まります']);
	});

	it('sends a class in two terms that are both on only once', async () => {
		const w = world();
		w.run(`INSERT INTO terms (id, timetable_id, name, start_date, end_date, sort_order) VALUES ('q4', 't1', 'Q4', '2026-09-01', '2027-02-08', 4)`);
		w.run(`INSERT INTO course_terms (course_id, term_id) VALUES ('c1', 'q4')`);
		expect((await fire(w, TUESDAY_1230)).count).toBe(1);
	});

	it('sends to every phone of the person, and to nobody who chose no time', async () => {
		const w = world();
		w.run(`INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth) VALUES ('d2', 'u1', 'https://push.example.test/2', 'k2', 'a2'), ('d3', 'u2', 'https://push.example.test/3', 'k3', 'a3')`);
		expect((await fire(w, TUESDAY_1230)).sent.map((s) => s.endpoint).sort()).toEqual(['https://push.example.test/1', 'https://push.example.test/2']);
	});

	it('removes a phone that has dropped its subscription', async () => {
		const w = world();
		await fire(w, TUESDAY_1230, 'gone');
		expect(w.db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions WHERE id = ?').get('d1')).toEqual({ n: 0 });
	});

	it('does not fail when sending does', async () => {
		const w = world();
		expect((await fire(w, TUESDAY_1230, new Error('push service down'))).count).toBe(1);
		expect((await fire(w, TUESDAY_1230, 'failed')).count).toBe(1);
	});

	it('does nothing without the keys', async () => {
		const w = world();
		const sent: unknown[] = [];
		const count = await sendDueReminders({ DB: d1(w.db) }, TUESDAY_1230, async (s) => (sent.push(s), 'sent' as const));
		expect([count, sent]).toEqual([0, []]);
	});

	it('sends 40 in the minute and hands the rest to the queue, none left out', async () => {
		const w = world();
		// 41 phones in all
		for (let i = 0; i < 40; i++) {
			w.run(`INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth) VALUES (?, 'u1', ?, 'k', 'a')`, `x${i}`, `https://push.example.test/x${i}`);
		}
		const queued: PushPart[] = [];
		const sent: string[] = [];
		const count = await sendDueReminders(
			{ DB: d1(w.db), VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', PUSH_QUEUE: { send: async (part) => queued.push(part) } },
			TUESDAY_1230,
			async (s) => (sent.push(s.endpoint), 'sent')
		);
		expect(count).toBe(41);
		expect(sent).toHaveLength(40);
		expect(queued).toHaveLength(1);
		expect(queued[0].items).toHaveLength(1);
		expect(new Set([...sent, ...queued[0].items.map((i) => i.endpoint)]).size).toBe(41);
		// Too late once the class has started (12:40)
		expect(queued[0].items[0].expires).toBe(at(12, 41));
	});

	it('reads a synced course from the shared data, as the timetable shows it', async () => {
		const w = world();
		w.run(`INSERT INTO universities (id, name) VALUES ('uni', 'テスト大学')`);
		w.run(`INSERT INTO shared_courses (id, university_id, year, title, source) VALUES ('sc1', 'uni', 2026, '新しい名前', 'user')`);
		// Someone else moved it from Tuesday 3rd in E10 to Friday 3rd in room 202
		w.run(`INSERT INTO shared_course_slots (id, shared_course_id, weekday, period_number, span, room) VALUES ('ss1', 'sc1', 5, 3, 1, '202')`);
		w.run(`UPDATE courses SET sync_mode = 'synced', shared_course_id = 'sc1' WHERE id = 'c1'`);
		expect((await fire(w, TUESDAY_1230)).count).toBe(0);
		const { sent } = await fire(w, at(12, 30, 2, 10));
		expect(sent.map((s) => [s.message.title, s.message.body])).toEqual([['3限 新しい名前 が10分後に始まります', '12:40開始 · 202']]);
		// Its own copy again once it is no longer synced
		w.run(`UPDATE courses SET sync_mode = 'personal' WHERE id = 'c1'`);
		expect((await fire(w, TUESDAY_1230)).sent.map((s) => s.message.title)).toEqual(['3限 サンプル演習 II が10分後に始まります']);
	});

	it('sends nothing on a day off, and follows a class moved to another day', async () => {
		const w = world();
		w.run(`INSERT INTO calendar_entries (id, timetable_id, kind, label, start_date, end_date) VALUES ('e1', 't1', 'off', '休み', '2026-09-28', '2026-09-30')`);
		expect((await fire(w, TUESDAY_1230)).count).toBe(0);
		w.run(`DELETE FROM calendar_entries`);
		// Tuesday's class held on Thursday 10/1 in the 5th period (16:00) instead
		w.run(`INSERT INTO course_moves (id, course_id, from_date, to_date, period, span, room) VALUES ('m1', 'c1', '2026-09-29', '2026-10-01', 5, 1, 'B2')`);
		expect((await fire(w, TUESDAY_1230)).count).toBe(0);
		const { sent } = await fire(w, at(15, 50, 1, 10));
		expect(sent.map((s) => [s.message.title, s.message.body])).toEqual([['5限 サンプル演習 II が10分後に始まります', '16:00開始 · B2']]);
	});

	it('sends once for a class moved onto its own period', async () => {
		const w = world();
		// The class of Tuesday 9/22 held on Tuesday 9/29 in its own 3rd period, in another room
		w.run(`INSERT INTO course_moves (id, course_id, from_date, to_date, period, span, room) VALUES ('m1', 'c1', '2026-09-22', '2026-09-29', 3, 1, 'B2')`);
		const { sent } = await fire(w, TUESDAY_1230);
		expect(sent.map((s) => s.message.body)).toEqual(['12:40開始 · B2']);
	});

	it('sends nothing in the quiet hours the person chose', async () => {
		const w = world();
		w.run(`UPDATE users SET notify = '{"quiet":{"from":"12:00","to":"13:00"}}' WHERE id = 'u1'`);
		expect((await fire(w, TUESDAY_1230)).count).toBe(0);
		w.run(`UPDATE users SET notify = '{"quiet":{"from":"23:00","to":"07:00"}}' WHERE id = 'u1'`);
		expect((await fire(w, TUESDAY_1230)).count).toBe(1);
	});
});
