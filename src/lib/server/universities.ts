import { and, asc, count, desc, eq, inArray, or, sql } from 'drizzle-orm';
import type { Db } from './db';
import { cleanText } from '$lib/text';
import { courses, feedback, reports, sharedCourses, timetables, universities, univVerifications, users, verifyTokens } from './db/schema';

export const UNIVERSITY_NAME_MAX = 40;
// A university someone typed in is offered to others once this many people use it, so a
// joke name or a typo stays with the one who wrote it
export const SUGGEST_MIN_USERS = 3;

// Full-width letters and odd spaces are folded so 「東京　大学」 and 「東京大学」 are one university.
export const normalizeUniversityName = cleanText;

// Names for the suggestions in はじめの設定 and 大学: the preset universities, and those
// that SUGGEST_MIN_USERS people or more use; presets first.
export function listUniversities(db: Db) {
	return db
		.select({
			id: universities.id,
			name: universities.name,
			source: universities.source,
			termPreset: universities.termPreset,
			periodPreset: universities.periodPreset
		})
		.from(universities)
		.where(
			or(
				eq(universities.source, 'preset'),
				sql`(select count(*) from ${users} where ${users.universityId} = ${universities.id}) >= ${SUGGEST_MIN_USERS}`
			)
		)
		// Sorted before the limit, so however many are added the presets stay in.
		.orderBy(desc(eq(universities.source, 'preset')), asc(universities.name))
		.limit(500);
}

/** The universities people typed in, with how many use each, for the admin page */
export function listUserUniversities(db: Db) {
	return db
		.select({
			id: universities.id,
			name: universities.name,
			users: count(users.id),
			domains: sql<number>`json_array_length(${universities.emailDomains})`
		})
		.from(universities)
		.leftJoin(users, eq(users.universityId, universities.id))
		.where(eq(universities.source, 'user'))
		.groupBy(universities.id)
		.orderBy(desc(count(users.id)), asc(universities.name));
}

export function getUniversity(db: Db, id: string) {
	return db.select().from(universities).where(eq(universities.id, id)).get();
}

/** The university with this name, added as a user-made one (no presets) when it's new. */
export async function findOrCreateUniversity(db: Db, input: string, userId: string) {
	const name = normalizeUniversityName(input);
	if (!name || [...name].length > UNIVERSITY_NAME_MAX) return null;
	await db
		.insert(universities)
		.values({ name, source: 'user', createdBy: userId })
		.onConflictDoNothing({ target: universities.name });
	return (await db.select().from(universities).where(eq(universities.name, name)).get()) ?? null;
}

// Addresses on an allowed domain or a dot-separated subdomain of one. A plain suffix check
// would let notexample.ac.jp through for example.ac.jp.
export function emailMatchesDomains(email: string, domains: string[]) {
	const host = email.slice(email.lastIndexOf('@') + 1).toLowerCase();
	return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

// Free mail and phone carriers: an address there says nothing about a university, so one is
// never taken as a university's domain, by the admin or in an application
const NOT_UNIVERSITY_DOMAINS = new Set([
	'gmail.com', 'googlemail.com', 'icloud.com', 'me.com', 'mac.com', 'yahoo.co.jp', 'yahoo.com', 'ymail.ne.jp',
	'outlook.com', 'outlook.jp', 'hotmail.com', 'hotmail.co.jp', 'live.jp', 'live.com', 'msn.com', 'aol.com',
	'proton.me', 'protonmail.com', 'zoho.com', 'yandex.com', 'mail.com', 'gmx.com', 'excite.co.jp',
	'biglobe.ne.jp', 'nifty.com', 'ocn.ne.jp', 'dion.ne.jp', 'so-net.ne.jp', 'plala.or.jp', 'docomo.ne.jp', 'ezweb.ne.jp', 'au.com', 'softbank.ne.jp', 'i.softbank.jp', 'ymobile.ne.jp'
]);
export const DOMAIN_MAX = 100;
export const DOMAINS_MAX = 10;

/** One mail domain as typed (「@u.example.ac.jp」 too), or null when it isn't one */
export function parseDomain(input: string): string | null {
	const d = input.normalize('NFKC').trim().toLowerCase().replace(/^@/, '');
	if (!d || d.length > DOMAIN_MAX) return null;
	if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(d)) return null;
	return d;
}

/** Whether a domain is a free mail or a phone carrier's, never a university's */
export const isPersonalMailDomain = (domain: string) => NOT_UNIVERSITY_DOMAINS.has(domain);

/**
 * Sets the mail domains of a user-made university, which opens 在籍確認 for it (and with it the
 * shared courses and screenshot import). `input` is one or more domains, split by spaces,
 * commas or new lines; empty closes it again. Null when saved, else what is wrong.
 */
export async function setUniversityDomains(db: Db, id: string, input: string) {
	const parts = input.split(/[\s,、，]+/).filter(Boolean);
	const domains: string[] = [];
	for (const part of parts) {
		const d = parseDomain(part);
		if (!d) return `「${part.slice(0, DOMAIN_MAX)}」はメールのドメインではありません`;
		if (isPersonalMailDomain(d)) return `${d} は大学のドメインではありません`;
		if (!domains.includes(d)) domains.push(d);
	}
	if (domains.length > DOMAINS_MAX) return `ドメインは${DOMAINS_MAX}個までです`;
	await db
		.update(universities)
		.set({ emailDomains: domains })
		.where(and(eq(universities.id, id), eq(universities.source, 'user')));
	return null;
}

/** A university someone typed in, for the admin to rename or delete; presets are left alone */
export function getUserUniversity(db: Db, id: string) {
	return db
		.select({
			id: universities.id,
			name: universities.name,
			users: count(users.id),
			emailDomains: universities.emailDomains,
			createdBy: universities.createdBy,
			creator: sql<string | null>`(select u.nickname from users u where u.id = "universities"."created_by")`
		})
		.from(universities)
		.leftJoin(users, eq(users.universityId, universities.id))
		.where(and(eq(universities.id, id), eq(universities.source, 'user')))
		.groupBy(universities.id)
		.get();
}

/** Renames a user-made university; null when the name is fine, else what is wrong */
export async function renameUniversity(db: Db, id: string, input: string) {
	const name = normalizeUniversityName(input);
	if (!name) return '名前を入力してください';
	if ([...name].length > UNIVERSITY_NAME_MAX) return `名前は${UNIVERSITY_NAME_MAX}文字までです`;
	const same = await db.select({ id: universities.id }).from(universities).where(eq(universities.name, name)).get();
	if (same && same.id !== id) return '同じ名前の大学がすでにあります';
	try {
		await db
			.update(universities)
			.set({ name })
			.where(and(eq(universities.id, id), eq(universities.source, 'user')));
	} catch {
		// Someone took the name between the check and the write
		return '同じ名前の大学がすでにあります';
	}
	return null;
}

/**
 * Deletes a user-made university (an unsuitable name). Whoever used it goes back to 未設定 and
 * keeps their timetables. Its shared courses go: courses synced to one become the person's own,
 * with the values they were seeing, so nothing in a timetable changes. One batch, so it all
 * happens or none of it does.
 */
export async function deleteUniversity(db: Db, id: string) {
	// Raw statements in a D1 batch can't take bound values, so the id goes in as text: ids are
	// UUIDs, and anything else is refused
	if (!/^[0-9a-zA-Z-]{1,64}$/.test(id)) return;
	// A preset university is never touched, nor anything that points at it
	const target = await db
		.select({ id: universities.id })
		.from(universities)
		.where(and(eq(universities.id, id), eq(universities.source, 'user')))
		.get();
	if (!target) return;
	const shared = db.select({ id: sharedCourses.id }).from(sharedCourses).where(eq(sharedCourses.universityId, id));
	const synced = `select c.id from courses c join shared_courses s on s.id = c.shared_course_id
		where s.university_id = '${id}' and c.sync_mode = 'synced'`;
	await db.batch([
		db.run(sql.raw(`delete from course_slots where course_id in (${synced})`)),
		db.run(sql.raw(`delete from course_teachers where course_id in (${synced})`)),
		db.run(
			sql.raw(`insert into course_slots (id, course_id, weekday, period_number, span, week_pattern, room)
			select lower(hex(randomblob(16))), c.id, s.weekday, s.period_number, s.span, s.week_pattern, s.room
			from courses c join shared_course_slots s on s.shared_course_id = c.shared_course_id
			where c.id in (${synced})`)
		),
		db.run(
			sql.raw(`insert into course_teachers (id, course_id, name, sort_order)
			select lower(hex(randomblob(16))), c.id, t.name, t.sort_order
			from courses c join shared_course_teachers t on t.shared_course_id = c.shared_course_id
			where c.id in (${synced})`)
		),
		db.run(
			sql.raw(`update courses set
			(title, delivery, intensive_from, intensive_to, credits) =
			(select s.title, s.delivery, s.intensive_from, s.intensive_to, s.credits from shared_courses s where s.id = courses.shared_course_id),
			sync_mode = 'personal'
			where id in (${synced})`)
		),
		db.update(courses).set({ sharedCourseId: null }).where(inArray(courses.sharedCourseId, shared)),
		db
			.update(reports)
			.set({ status: 'closed' })
			.where(and(eq(reports.targetType, 'shared_course'), inArray(reports.targetId, shared))),
		db.delete(sharedCourses).where(eq(sharedCourses.universityId, id)),
		db.update(users).set({ universityId: null }).where(eq(users.universityId, id)),
		db.update(timetables).set({ universityId: null }).where(eq(timetables.universityId, id)),
		db.delete(univVerifications).where(eq(univVerifications.universityId, id)),
		db.delete(verifyTokens).where(eq(verifyTokens.universityId, id)),
		db.delete(universities).where(and(eq(universities.id, id), eq(universities.source, 'user')))
	]);
}

/** Names of the universities whose members can take 在籍確認 (they have a mail domain) */
export async function verifiableNames(db: Db) {
	const rows = await db
		.select({ name: universities.name })
		.from(universities)
		.where(sql`json_array_length(${universities.emailDomains}) > 0`);
	return rows.map((r) => r.name);
}

export const REQUEST_NOTE_MAX = 500;
// Sends of 不具合・要望 a day, the limit an application shares with them
export const FEEDBACK_DAILY_MAX = 10;
// How an application starts in 不具合・要望, so the admin sees it for what it is
export const requestHeading = (name: string) => `【大学の対応申請】${name}`;

/**
 * An application for a university to take 在籍確認: sent as a 要望 (feedback) with the
 * university and the mail domain the person gave, for the admin to check and set by hand.
 * One per person and university. Null when sent, else the message and status to show.
 */
export async function sendUniversityRequest(
	db: Db,
	userId: string,
	university: { name: string },
	input: { domain: string; note: string }
): Promise<{ message: string; status: number } | null> {
	const domain = parseDomain(input.domain);
	if (!domain) return { message: '大学のメールアドレスの@から後ろを入れてください（例：mail.example.ac.jp）', status: 400 };
	if (isPersonalMailDomain(domain)) return { message: `${domain} は大学のアドレスではありません。大学から配られたアドレスの@から後ろを入れてください`, status: 400 };
	const note = input.note.trim();
	if ([...note].length > REQUEST_NOTE_MAX) return { message: `ひとことは${REQUEST_NOTE_MAX}文字までです`, status: 400 };
	const heading = requestHeading(university.name);
	const body = `${heading}\nメールのドメイン：${domain}${note ? `\n\n${note}` : ''}`;
	const prefix = `${heading}\n`;
	// substr counts characters, not UTF-16 units
	const prefixLength = [...prefix].length;
	const since = Date.now() - 24 * 60 * 60 * 1000;
	const sent = await db
		.select({ id: feedback.id })
		.from(feedback)
		.where(and(eq(feedback.userId, userId), sql`substr(${feedback.body}, 1, ${prefixLength}) = ${prefix}`))
		.get();
	if (sent) return { message: 'この大学の申請はもう送っています。返事は「不具合・要望を送る」の「送ったもの」に届きます', status: 409 };
	// Counted and saved in one statement, as in /feedback
	const saved = await db.run(sql`
		insert into ${feedback} (id, user_id, kind, body)
		select ${crypto.randomUUID()}, ${userId}, 'request', ${body}
		where (select count(*) from ${feedback} where ${feedback.userId} = ${userId} and ${feedback.createdAt} >= ${since}) < ${FEEDBACK_DAILY_MAX}
		and not exists (select 1 from ${feedback} where ${feedback.userId} = ${userId} and substr(${feedback.body}, 1, ${prefixLength}) = ${prefix})`);
	if (!saved.meta.changes) {
		// The same application sent twice at once: the other one was saved
		const other = await db
			.select({ id: feedback.id })
			.from(feedback)
			.where(and(eq(feedback.userId, userId), sql`substr(${feedback.body}, 1, ${prefixLength}) = ${prefix}`))
			.get();
		if (other) return { message: 'この大学の申請はもう送っています。返事は「不具合・要望を送る」の「送ったもの」に届きます', status: 409 };
		return { message: '本日の送信上限に達しました。明日もう一度送ってください', status: 429 };
	}
	return null;
}
