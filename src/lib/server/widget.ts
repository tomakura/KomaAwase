// Home Screen widgets: a widget asks for a code, the person types it in while signed in, and
// from then on the widget's token reads their classes of today and tomorrow, and nothing else.
import { and, count, desc, eq, gt, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { classesOn } from '$lib/day-classes';
import { academicYear, addDays, tokyoTime, weekdayOf } from '$lib/time';
import { generateToken, hashToken } from './auth/token';
import type { Db } from './db';
import { users, widgetLinks } from './db/schema';
import { findTimetable, loadTimetable } from './timetable';

const HOUR = 60 * 60 * 1000;
const CODE_LIFETIME = 15 * 60 * 1000;
const UNUSED_LIFETIME = 90 * 24 * HOUR;
export const WIDGETS_MAX = 5;

/** Eight digits, each as likely as the others */
function newCode() {
	const limit = Math.floor(2 ** 32 / 1e8) * 1e8;
	let n: number;
	do n = crypto.getRandomValues(new Uint32Array(1))[0];
	while (n >= limit);
	return String(n % 1e8).padStart(8, '0');
}

/** What was typed as digits only (full-width ones too), or null when it can't be a code */
export function readCode(value: string) {
	const code = value.normalize('NFKC').replace(/[\s-]/g, '');
	return /^\d{8}$/.test(code) ? code : null;
}

export async function startPairing(db: Db) {
	const now = Date.now();
	await db.delete(widgetLinks).where(lt(widgetLinks.expiresAt, new Date(now)));
	const token = generateToken();
	const id = await hashToken(token);
	const expiresAt = new Date(now + CODE_LIFETIME);
	// A code someone else is using right now is drawn again
	for (let i = 0; i < 5; i++) {
		const code = newCode();
		const made = await db.insert(widgetLinks).values({ id, code, expiresAt }).onConflictDoNothing().returning({ id: widgetLinks.id });
		if (made.length) return { token, code, expiresAt };
	}
	throw new Error('No free widget code');
}

export async function claimWidget(db: Db, userId: string, code: string): Promise<'ok' | 'unknown' | 'full'> {
	const [mine] = await db.select({ n: count() }).from(widgetLinks).where(eq(widgetLinks.userId, userId));
	if ((mine?.n ?? 0) >= WIDGETS_MAX) return 'full';
	const now = new Date();
	const linked = await db
		.update(widgetLinks)
		.set({ userId, code: null, expiresAt: null, linkedAt: now })
		.where(and(eq(widgetLinks.code, code), isNull(widgetLinks.userId), gt(widgetLinks.expiresAt, now)))
		.returning({ id: widgetLinks.id });
	return linked.length ? 'ok' : 'unknown';
}

export function listWidgets(db: Db, userId: string) {
	return db
		.select({ id: widgetLinks.id, linkedAt: widgetLinks.linkedAt, lastUsedAt: widgetLinks.lastUsedAt })
		.from(widgetLinks)
		.where(eq(widgetLinks.userId, userId))
		.orderBy(desc(widgetLinks.linkedAt));
}

export async function unlinkWidget(db: Db, userId: string, id: string) {
	await db.delete(widgetLinks).where(and(eq(widgetLinks.id, id), eq(widgetLinks.userId, userId)));
}

/** For the daily sweep: codes nobody typed in, and widgets that stopped asking */
export function staleWidgets(db: Db, now: Date) {
	return db
		.delete(widgetLinks)
		.where(
			or(
				lt(widgetLinks.expiresAt, now),
				and(
					isNotNull(widgetLinks.userId),
					lt(sql`coalesce(${widgetLinks.lastUsedAt}, ${widgetLinks.linkedAt})`, now.getTime() - UNUSED_LIFETIME)
				)
			)
		);
}

/** The person a widget's token reads for; 'pending' before its code is typed in, null when it is not (or no longer) good */
export async function widgetOwner(db: Db, token: string): Promise<{ userId: string } | 'pending' | null> {
	const id = await hashToken(token);
	const row = await db
		.select({ link: widgetLinks, suspendedAt: users.suspendedAt })
		.from(widgetLinks)
		.leftJoin(users, eq(users.id, widgetLinks.userId))
		.where(eq(widgetLinks.id, id))
		.get();
	if (!row || row.suspendedAt) return null;
	const now = Date.now();
	const { userId, expiresAt, lastUsedAt } = row.link;
	if (!userId) return expiresAt && expiresAt.getTime() > now ? 'pending' : null;
	if (!lastUsedAt || now - lastUsedAt.getTime() > HOUR) {
		await db.update(widgetLinks).set({ lastUsedAt: new Date(now) }).where(eq(widgetLinks.id, id));
	}
	return { userId };
}

/** Today's and tomorrow's classes: tomorrow's for a widget that hasn't asked again since midnight */
export async function widgetDays(db: Db, userId: string, now = Date.now()) {
	const today = tokyoTime(now).date;
	const timetable = await findTimetable(db, userId, academicYear(today));
	// No viewer: the absences and what other people marked are not even read
	const loaded = timetable ? await loadTimetable(db, timetable.id, today) : null;
	return {
		periods: loaded?.periods ?? [],
		days: [today, addDays(today, 1)].map((date) => {
			const day = loaded ? classesOn(date, loaded) : null;
			return {
				date,
				weekday: weekdayOf(date),
				off: day?.off?.label ?? null,
				exam: day?.exam?.label ?? null,
				classes: (day?.items ?? []).map((c) => ({
					id: c.courseId,
					title: c.title,
					color: c.color,
					period: c.period,
					span: c.span,
					start: c.start,
					end: c.end,
					room: c.room,
					status: c.status,
					movedTo: c.status === 'away' && c.move ? { date: c.move.toDate, period: c.move.period } : null
				}))
			};
		})
	};
}
