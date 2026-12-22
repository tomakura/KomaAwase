// Tables are described in the specs under docs/spec/. Friends and groups come with their features.
import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const id = () =>
	text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID());
const createdAt = () =>
	integer('created_at', { mode: 'timestamp_ms' })
		.notNull()
		.default(sql`(unixepoch() * 1000)`);

// --- accounts & auth ---

// Which notifications to send; a missing key means the kind's default (NOTIFY_KINDS in
// src/lib/notify.ts). `quiet`: the hours (HH:MM, Japan time) nothing is sent, when set.
export type NotifySettings = Partial<
	Record<
		| 'friendRequest'
		| 'friendAccepted'
		| 'importDone'
		| 'groupJoin'
		| 'groupRequest'
		| 'groupApproved'
		| 'planEve'
		| 'taskMorning'
		| 'taskBefore3h'
		| 'taskBefore1h'
		| 'attendance'
		| 'sharedChange'
		| 'feedbackReply',
		boolean
	>
> & { quiet?: { from: string; to: string } };

// A day or days off, or an exam period, in a university's calendar or someone's timetable
export type CalendarEntry = { kind: 'off' | 'exam'; label: string; start: string; end: string };

// A university's calendar for one academic year, with where it came from and when that was checked
export type CalendarPreset = { year: number; source: string; checkedAt: string; entries: CalendarEntry[] };

// `photo` is when the user's photo (user_photos) was last set, which also busts caches
export type UserIcon = { color: string; text: string; photo?: number };

export const users = sqliteTable('users', {
	id: id(),
	email: text('email').notNull().unique(),
	nickname: text('nickname'),
	googleSub: text('google_sub').unique(),
	// The last Google sign-in: when Google last vouched that the account holds its address
	googleAt: integer('google_at', { mode: 'timestamp_ms' }),
	// A character on a color, or a photo; null until the user picks one (the nickname's first character is shown)
	icon: text('icon', { mode: 'json' }).$type<UserIcon>(),
	theme: text('theme', { enum: ['system', 'light', 'dark'] })
		.notNull()
		.default('system'),
	// 1 = Monday ... 7 = Sunday
	daysShown: text('days_shown', { mode: 'json' })
		.$type<number[]>()
		.notNull()
		.default(sql`'[1,2,3,4,5]'`),
	// The user's university; new timetables start from its preset. Not a foreign key: adding
	// one would rebuild the users table, which everything else references.
	universityId: text('university_id'),
	// Set when はじめの設定 is done
	setupAt: integer('setup_at', { mode: 'timestamp_ms' }),
	// In the link friends open to send a request. Made the first time it is needed.
	friendCode: text('friend_code').unique(),
	role: text('role', { enum: ['admin'] }),
	notify: text('notify', { mode: 'json' }).$type<NotifySettings>(),
	// How far the enrollment check prompts have gone (see verify-prompt.ts): null = none shown yet.
	// Reset to null when the person verifies.
	verifyPromptStage: integer('verify_prompt_stage'),
	// Set by an admin: signed out everywhere, the login refuses the account, others don't see it
	suspendedAt: integer('suspended_at', { mode: 'timestamp_ms' }),
	// Whether the cancellations this person marks on a synced course count for others
	shareCancellations: integer('share_cancellations', { mode: 'boolean' }).notNull().default(true),
	// What friends see of the timetable: all of it, only when they are busy, or nothing
	friendShare: text('friend_share', { enum: ['all', 'free', 'none'] })
		.notNull()
		.default('all'),
	// When they last agreed to send screenshots to the AI services abroad (each import asks)
	importConsentAt: integer('import_consent_at', { mode: 'timestamp_ms' }),
	// Which wording of 読み込む前に they agreed to then (IMPORT_CONSENT_VERSION in src/lib/import-consent.ts)
	importConsentVersion: text('import_consent_version'),
	createdAt: createdAt()
});

// The icon photo: a 256px square JPEG made in the browser, base64. Kept apart from users,
// which every request reads.
export const userPhotos = sqliteTable('user_photos', {
	userId: text('user_id')
		.primaryKey()
		.references(() => users.id, { onDelete: 'cascade' }),
	jpeg: text('jpeg').notNull(),
	updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull()
});

// A browser that agreed to receive notifications (Web Push). The keys are the browser's
// public ones for encrypting to it.
export const pushSubscriptions = sqliteTable(
	'push_subscriptions',
	{
		id: id(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		endpoint: text('endpoint').notNull().unique(),
		p256dh: text('p256dh').notNull(),
		auth: text('auth').notNull(),
		// The session that turned it on, so logging that device out stops its notifications.
		// Not a foreign key; null for ones made before this was kept.
		sessionId: text('session_id'),
		// The last time a notification reached the push service for it, and the last time one
		// didn't, for the checks in 通知 → 届かないときは
		lastOkAt: integer('last_ok_at', { mode: 'timestamp_ms' }),
		lastFailedAt: integer('last_failed_at', { mode: 'timestamp_ms' }),
		createdAt: createdAt()
	},
	(t) => [index('push_subscriptions_user_idx').on(t.userId)]
);

// How long before a class starts a user wants a notification (src/lib/reminder.ts): up to
// three rows each. Read every minute by the reminder cron (src/lib/server/reminders.ts).
export const classReminders = sqliteTable(
	'class_reminders',
	{
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		minutes: integer('minutes').notNull()
	},
	(t) => [primaryKey({ columns: [t.userId, t.minutes] })]
);

export const passkeys = sqliteTable(
	'passkeys',
	{
		// WebAuthn credential ID (base64url)
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		// base64url; Workers has no Node Buffer for blob columns
		publicKey: text('public_key').notNull(),
		counter: integer('counter').notNull().default(0),
		transports: text('transports', { mode: 'json' }).$type<string[]>(),
		deviceType: text('device_type'),
		backedUp: integer('backed_up', { mode: 'boolean' }).notNull().default(false),
		name: text('name'),
		createdAt: createdAt(),
		lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' })
	},
	(t) => [index('passkeys_user_idx').on(t.userId)]
);

// id is the SHA-256 of the cookie token, so a leaked table can't be replayed. The times and
// the browser are null for sessions made before they were kept (shown as 不明な端末).
export const sessions = sqliteTable(
	'sessions',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }),
		// Updated at most once an hour
		lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }),
		userAgent: text('user_agent'),
		// When the person last signed in on it, for what asks them to sign in again first
		authedAt: integer('authed_at', { mode: 'timestamp_ms' })
	},
	(t) => [index('sessions_user_idx').on(t.userId)]
);

// Home Screen widgets that may read this person's classes of the day, and nothing else
// (src/lib/server/widget.ts). `id` is the hash of the widget's token. Until someone types its
// `code` in, a row belongs to nobody and runs out at `expires_at`; both are null after that.
export const widgetLinks = sqliteTable(
	'widget_links',
	{
		id: text('id').primaryKey(),
		userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
		code: text('code'),
		expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
		linkedAt: integer('linked_at', { mode: 'timestamp_ms' }),
		// Updated at most once an hour
		lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' })
	},
	(t) => [uniqueIndex('widget_links_code_idx').on(t.code), index('widget_links_user_idx').on(t.userId)]
);

// WebAuthn challenges, looked up by an id kept in a short-lived cookie.
export const authChallenges = sqliteTable('auth_challenges', {
	id: id(),
	challenge: text('challenge').notNull(),
	userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
	expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull()
});

// Counts that must hold across all users, such as mail sent per hour and per day. A row is
// dropped once it has expired.
export const rateCounts = sqliteTable('rate_counts', {
	key: text('key').primaryKey(),
	n: integer('n').notNull().default(0),
	expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull()
});

// Email sign-in links. id is the SHA-256 of the token in the link.
export const emailTokens = sqliteTable('email_tokens', {
	id: text('id').primaryKey(),
	email: text('email').notNull(),
	expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull()
});

// --- universities & timetables ---

export type TermPreset = { name: string; group?: string; start?: string; end?: string }[];
export type PeriodPreset = { number: number; start: string; end: string }[];

export const universities = sqliteTable(
	'universities',
	{
		id: id(),
		name: text('name').notNull(),
		// matched exactly or as dot-separated subdomains, never by plain suffix
		emailDomains: text('email_domains', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
		// Dates are for one academic year and are copied only into a timetable of that year.
		termPreset: text('term_preset', { mode: 'json' }).$type<TermPreset>(),
		periodPreset: text('period_preset', { mode: 'json' }).$type<PeriodPreset>(),
		// Days off and exam periods; offered to people, who add them to their timetable if they want
		calendarPreset: text('calendar_preset', { mode: 'json' }).$type<CalendarPreset>(),
		// 'user' for a university someone typed in; it has no presets
		source: text('source', { enum: ['preset', 'user'] })
			.notNull()
			.default('preset'),
		// Who typed it in, for the admin; cleared when their account is deleted. Unknown for
		// those added before this was kept.
		createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' })
	},
	(t) => [uniqueIndex('universities_name_idx').on(t.name)]
);

export const timetables = sqliteTable(
	'timetables',
	{
		id: id(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		universityId: text('university_id').references(() => universities.id),
		year: integer('year').notNull(),
		name: text('name').notNull(),
		archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
		createdAt: createdAt()
	},
	// One timetable per academic year
	(t) => [uniqueIndex('timetables_user_year_idx').on(t.userId, t.year)]
);

export const terms = sqliteTable(
	'terms',
	{
		id: id(),
		timetableId: text('timetable_id')
			.notNull()
			.references(() => timetables.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		// 前期 / 後期 for quarters; shown above the term tabs
		groupName: text('group_name'),
		startDate: text('start_date'), // YYYY-MM-DD
		endDate: text('end_date'),
		sortOrder: integer('sort_order').notNull()
	},
	(t) => [index('terms_timetable_idx').on(t.timetableId)]
);

export const periods = sqliteTable(
	'periods',
	{
		id: id(),
		timetableId: text('timetable_id')
			.notNull()
			.references(() => timetables.id, { onDelete: 'cascade' }),
		number: integer('number').notNull(), // 0限 is allowed
		startTime: text('start_time').notNull(), // HH:MM
		endTime: text('end_time').notNull()
	},
	(t) => [uniqueIndex('periods_timetable_number_idx').on(t.timetableId, t.number)]
);

export const courses = sqliteTable(
	'courses',
	{
		id: id(),
		timetableId: text('timetable_id')
			.notNull()
			.references(() => timetables.id, { onDelete: 'cascade' }),
		// shared_courses.id. Not a foreign key: adding one would rebuild this table, and shared
		// courses are deleted only by an admin, folding one into another (mergeShared) or taking
		// one down (removeShared), which move or clear these links first.
		sharedCourseId: text('shared_course_id'),
		syncMode: text('sync_mode', { enum: ['synced', 'personal'] })
			.notNull()
			.default('personal'),
		title: text('title').notNull(),
		color: text('color').notNull().default('gray'),
		// Only for courses without slots
		delivery: text('delivery', { enum: ['ondemand', 'intensive'] }),
		intensiveFrom: text('intensive_from'), // YYYY-MM-DD
		intensiveTo: text('intensive_to'),
		// Credits (単位数); a synced course reads the shared course's instead
		credits: real('credits'),
		// How many absences the class allows, for the warning; personal
		absenceLimit: integer('absence_limit'),
		// Personal links: where to mark attendance on a phone (sent when the class starts), and
		// the online class with its password
		attendanceUrl: text('attendance_url'),
		onlineUrl: text('online_url'),
		onlinePassword: text('online_password'),
		// When this person last saw the shared course's changes (synced only); edits by others
		// after it are shown as changed. Null: since syncing began
		sharedSeenAt: integer('shared_seen_at', { mode: 'timestamp_ms' }),
		createdAt: createdAt()
	},
	(t) => [
		index('courses_timetable_idx').on(t.timetableId),
		index('courses_shared_course_idx').on(t.sharedCourseId)
	]
);

export const courseTerms = sqliteTable(
	'course_terms',
	{
		courseId: text('course_id')
			.notNull()
			.references(() => courses.id, { onDelete: 'cascade' }),
		termId: text('term_id')
			.notNull()
			.references(() => terms.id, { onDelete: 'cascade' })
	},
	(t) => [primaryKey({ columns: [t.courseId, t.termId] })]
);

// No rows = on-demand / intensive course.
export const courseSlots = sqliteTable(
	'course_slots',
	{
		id: id(),
		courseId: text('course_id')
			.notNull()
			.references(() => courses.id, { onDelete: 'cascade' }),
		weekday: integer('weekday').notNull(), // 1 = Monday ... 7 = Sunday
		periodNumber: integer('period_number').notNull(),
		span: integer('span').notNull().default(1),
		weekPattern: text('week_pattern', { enum: ['every', 'odd', 'even'] })
			.notNull()
			.default('every'),
		room: text('room')
	},
	(t) => [index('course_slots_course_idx').on(t.courseId)]
);

export const courseTeachers = sqliteTable(
	'course_teachers',
	{
		id: id(),
		courseId: text('course_id')
			.notNull()
			.references(() => courses.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		sortOrder: integer('sort_order').notNull()
	},
	(t) => [index('course_teachers_course_idx').on(t.courseId)]
);

// Memos, tasks and cancellations. They belong to the course, so every slot shows the same ones.
export const courseNotes = sqliteTable(
	'course_notes',
	{
		id: id(),
		courseId: text('course_id')
			.notNull()
			.references(() => courses.id, { onDelete: 'cascade' }),
		kind: text('kind', { enum: ['memo', 'task', 'cancel'] }).notNull(),
		// memo: the day it is about; cancel: the day the class is cancelled (YYYY-MM-DD)
		date: text('date'),
		body: text('body').notNull().default(''),
		due: text('due'), // task, YYYY-MM-DD
		dueTime: text('due_time'), // task, HH:MM; only with a due date
		// task: where it is handed in, words or a link
		submitTo: text('submit_to'),
		// task: the small steps to check off
		steps: text('steps', { mode: 'json' }).$type<TaskStep[]>(),
		// task: the same id on each of a weekly homework's copies, made at once
		seriesId: text('series_id'),
		done: integer('done', { mode: 'boolean' }).notNull().default(false),
		// memo: place in the order the person set by hand (top is smallest); null until they do
		sortOrder: integer('sort_order'),
		createdAt: createdAt()
	},
	(t) => [
		index('course_notes_course_idx').on(t.courseId),
		// The homework due on a day (the notifications look it up every minute)
		index('course_notes_due_idx').on(t.due, t.dueTime)
	]
);

export type TaskStep = { text: string; done: boolean };

// A single class held on another day or in another period: on `fromDate` it doesn't meet,
// on `toDate` it does, in `period` (and the `span` - 1 after it). Personal, like cancellations.
export const courseMoves = sqliteTable(
	'course_moves',
	{
		id: id(),
		courseId: text('course_id')
			.notNull()
			.references(() => courses.id, { onDelete: 'cascade' }),
		fromDate: text('from_date').notNull(), // YYYY-MM-DD
		toDate: text('to_date').notNull(),
		period: integer('period').notNull(),
		span: integer('span').notNull().default(1),
		room: text('room'),
		createdAt: createdAt()
	},
	(t) => [index('course_moves_course_idx').on(t.courseId)]
);

// Days off (holidays, the university's breaks) and exam periods in a timetable. Off days have
// no classes. One row may cover several days (start to end, both included).
export const calendarEntries = sqliteTable(
	'calendar_entries',
	{
		id: id(),
		timetableId: text('timetable_id')
			.notNull()
			.references(() => timetables.id, { onDelete: 'cascade' }),
		kind: text('kind', { enum: ['off', 'exam'] }).notNull(),
		label: text('label').notNull(),
		start: text('start_date').notNull(), // YYYY-MM-DD
		end: text('end_date').notNull(),
		createdAt: createdAt()
	},
	(t) => [index('calendar_entries_timetable_idx').on(t.timetableId, t.start)]
);

// The classes missed, one row a period, so a mistake can be taken back. Personal: never shared.
export const courseAbsences = sqliteTable(
	'course_absences',
	{
		id: id(),
		courseId: text('course_id')
			.notNull()
			.references(() => courses.id, { onDelete: 'cascade' }),
		date: text('date').notNull(), // YYYY-MM-DD
		// The period missed (0限 is a period); -1 for the whole day (rows from before periods
		// were kept, and days the class has no slot). WHOLE_DAY in src/lib/courses.ts
		period: integer('period').notNull().default(-1),
		createdAt: createdAt()
	},
	(t) => [uniqueIndex('course_absences_course_date_period_idx').on(t.courseId, t.date, t.period)]
);

// One row a day, written by the daily cron: what the graphs in 運営 → 数字 can't work out
// afterwards, since who opened the app lasts only as "last seen".
export const dailyStats = sqliteTable('daily_stats', {
	date: text('date').primaryKey(), // YYYY-MM-DD, Japan time
	users: integer('users').notNull(),
	activeDay: integer('active_day').notNull(), // opened the app in the 24 hours before
	activeWeek: integer('active_week').notNull(),
	verified: integer('verified').notNull()
});

// A day whose shared cancellation the admin has taken down (a prank, a mistake): nobody sees
// it as a cancellation for that class on that date.
export const cancellationHides = sqliteTable(
	'cancellation_hides',
	{
		sharedCourseId: text('shared_course_id')
			.notNull()
			.references(() => sharedCourses.id, { onDelete: 'cascade' }),
		date: text('date').notNull(), // YYYY-MM-DD
		createdAt: createdAt()
	},
	(t) => [primaryKey({ columns: [t.sharedCourseId, t.date] })]
);

// Things to remember that belong to the person, not to a class: a test, a circle meeting, an
// interview. A class's homework stays in course_notes; the 予定 tab shows both.
export const events = sqliteTable(
	'events',
	{
		id: id(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		title: text('title').notNull(),
		date: text('date').notNull(), // YYYY-MM-DD
		startTime: text('start_time'), // HH:MM, or null for all day
		endTime: text('end_time'),
		place: text('place'),
		memo: text('memo'),
		// A class it belongs to, such as its test; it stays when the class is deleted
		courseId: text('course_id').references(() => courses.id, { onDelete: 'set null' }),
		// An exam, with what it covers and what to bring
		exam: integer('exam', { mode: 'boolean' }).notNull().default(false),
		scope: text('scope'),
		bring: text('bring'),
		createdAt: createdAt()
	},
	(t) => [index('events_user_date_idx').on(t.userId, t.date)]
);

// Files kept with a course. The bytes are on the rental server (relay/files.php) under
// storage_key; only the Worker can reach them.
export const courseFiles = sqliteTable(
	'course_files',
	{
		id: id(),
		courseId: text('course_id')
			.notNull()
			.references(() => courses.id, { onDelete: 'cascade' }),
		storageKey: text('storage_key').notNull().unique(),
		name: text('name').notNull(),
		mime: text('mime').notNull(),
		size: integer('size').notNull(),
		createdAt: createdAt()
	},
	(t) => [index('course_files_course_idx').on(t.courseId)]
);

// --- shared course data, per university and year ---

export const sharedCourses = sqliteTable(
	'shared_courses',
	{
		id: id(),
		universityId: text('university_id')
			.notNull()
			.references(() => universities.id),
		year: integer('year').notNull(),
		code: text('code'), // course code in the syllabus
		title: text('title').notNull(),
		// Term names such as Q3, set when the course is added; only used to narrow searches
		terms: text('terms', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
		delivery: text('delivery', { enum: ['ondemand', 'intensive'] }),
		intensiveFrom: text('intensive_from'),
		intensiveTo: text('intensive_to'),
		credits: real('credits'),
		source: text('source', { enum: ['syllabus', 'user'] }).notNull(),
		// From the syllabus (source syllabus): 授業概要・到達目標 and the plan of each class, which a
		// timetable that adds the course gets as two memos; when it was last read from the syllabus
		syllabusOutline: text('syllabus_outline'),
		syllabusSchedule: text('syllabus_schedule'),
		syllabusCheckedAt: integer('syllabus_checked_at', { mode: 'timestamp_ms' }),
		version: integer('version').notNull().default(1),
		createdAt: createdAt(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`)
	},
	(t) => [
		index('shared_courses_university_year_idx').on(t.universityId, t.year),
		// One shared course per syllabus course
		uniqueIndex('shared_courses_code_idx').on(t.universityId, t.year, t.code)
	]
);

export const sharedCourseSlots = sqliteTable(
	'shared_course_slots',
	{
		id: id(),
		sharedCourseId: text('shared_course_id')
			.notNull()
			.references(() => sharedCourses.id, { onDelete: 'cascade' }),
		weekday: integer('weekday').notNull(),
		periodNumber: integer('period_number').notNull(),
		span: integer('span').notNull().default(1),
		// Every week, or only odd or even weeks of the term
		weekPattern: text('week_pattern', { enum: ['every', 'odd', 'even'] })
			.notNull()
			.default('every'),
		room: text('room')
	},
	(t) => [
		index('shared_course_slots_course_idx').on(t.sharedCourseId),
		index('shared_course_slots_slot_idx').on(t.weekday, t.periodNumber)
	]
);

export const sharedCourseTeachers = sqliteTable(
	'shared_course_teachers',
	{
		id: id(),
		sharedCourseId: text('shared_course_id')
			.notNull()
			.references(() => sharedCourses.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		sortOrder: integer('sort_order').notNull()
	},
	(t) => [index('shared_course_teachers_course_idx').on(t.sharedCourseId)]
);

// Every change with the values before and after, so it can be undone.
// The user is cleared, not the edit, when their account is deleted.
export const sharedCourseEdits = sqliteTable(
	'shared_course_edits',
	{
		id: id(),
		sharedCourseId: text('shared_course_id')
			.notNull()
			.references(() => sharedCourses.id, { onDelete: 'cascade' }),
		userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
		diff: text('diff', { mode: 'json' }).$type<{ before: unknown; after: unknown }>().notNull(),
		createdAt: createdAt()
	},
	(t) => [index('shared_course_edits_course_idx').on(t.sharedCourseId)]
);

// --- friends & groups ---

// One row per pair of people, whoever asked; `pair` is the two ids in order.
// Timetables are visible to each other only once the request is accepted.
export const friendships = sqliteTable(
	'friendships',
	{
		id: id(),
		requesterId: text('requester_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		addresseeId: text('addressee_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		pair: text('pair').notNull().unique(),
		status: text('status', { enum: ['pending', 'accepted'] })
			.notNull()
			.default('pending'),
		createdAt: createdAt(),
		acceptedAt: integer('accepted_at', { mode: 'timestamp_ms' })
	},
	(t) => [
		index('friendships_requester_idx').on(t.requesterId),
		index('friendships_addressee_idx').on(t.addresseeId)
	]
);

// Blocking wins over friendships and groups: neither sees the other's timetable.
export const blocks = sqliteTable(
	'blocks',
	{
		blockerId: text('blocker_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		blockedId: text('blocked_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		createdAt: createdAt()
	},
	(t) => [primaryKey({ columns: [t.blockerId, t.blockedId] }), index('blocks_blocked_idx').on(t.blockedId)]
);

// Circles and seminars. The table isn't called `groups`, which SQLite also uses as a keyword.
export const groups = sqliteTable('friend_groups', {
	id: id(),
	name: text('name').notNull(),
	// Passed to the longest-standing member when the owner leaves
	ownerId: text('owner_id').references(() => users.id, { onDelete: 'set null' }),
	inviteCode: text('invite_code').notNull().unique(),
	// Chosen when the invite is made: when it stops working, and how many more people it lets
	// in (joining or asking to). Null is no limit.
	inviteExpiresAt: integer('invite_expires_at', { mode: 'timestamp_ms' }),
	inviteUsesLeft: integer('invite_uses_left'),
	// Whether the owner approves each person who opens the invite
	approval: integer('approval', { mode: 'boolean' }).notNull().default(false),
	// As a user's: null until chosen, when the name's first character shows
	icon: text('icon', { mode: 'json' }).$type<UserIcon>(),
	createdAt: createdAt()
});

// A group's icon photo, kept as a user's is (user_photos)
export const groupPhotos = sqliteTable('group_photos', {
	groupId: text('group_id')
		.primaryKey()
		.references(() => groups.id, { onDelete: 'cascade' }),
	jpeg: text('jpeg').notNull(),
	updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull()
});

export const groupMembers = sqliteTable(
	'group_members',
	{
		groupId: text('group_id')
			.notNull()
			.references(() => groups.id, { onDelete: 'cascade' }),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		// Whether the other members see this member's timetable; chosen when joining
		shareTimetable: integer('share_timetable', { mode: 'boolean' }).notNull().default(true),
		// With shareTimetable: they see only when this member is busy, not the classes
		freeOnly: integer('free_only', { mode: 'boolean' }).notNull().default(false),
		// 'admin': helps the owner let people in and make them leave
		role: text('role', { enum: ['admin'] }),
		joinedAt: createdAt()
	},
	(t) => [primaryKey({ columns: [t.groupId, t.userId] }), index('group_members_user_idx').on(t.userId)]
);

// People asking to join a group that needs approval. Their choice of sharing waits here.
export const groupRequests = sqliteTable(
	'group_requests',
	{
		groupId: text('group_id')
			.notNull()
			.references(() => groups.id, { onDelete: 'cascade' }),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		shareTimetable: integer('share_timetable', { mode: 'boolean' }).notNull().default(true),
		freeOnly: integer('free_only', { mode: 'boolean' }).notNull().default(false),
		createdAt: createdAt()
	},
	(t) => [primaryKey({ columns: [t.groupId, t.userId] }), index('group_requests_user_idx').on(t.userId)]
);

// People the owner made leave; the invite no longer lets them in until the owner allows it
export const groupBans = sqliteTable(
	'group_bans',
	{
		groupId: text('group_id')
			.notNull()
			.references(() => groups.id, { onDelete: 'cascade' }),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		createdAt: createdAt()
	},
	(t) => [primaryKey({ columns: [t.groupId, t.userId] })]
);

// --- operations ---

// A warning from an admin. It fills the screen on every device of the person until they press
// 理解しました, which sets acknowledgedAt. The admin is cleared, not the warning, when their
// account is deleted.
export const warnings = sqliteTable(
	'warnings',
	{
		id: id(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		body: text('body').notNull(),
		sentBy: text('sent_by').references(() => users.id, { onDelete: 'set null' }),
		createdAt: createdAt(),
		acknowledgedAt: integer('acknowledged_at', { mode: 'timestamp_ms' })
	},
	(t) => [index('warnings_user_idx').on(t.userId)]
);

// Reports about people, groups and shared course data. The reporter is cleared, not the
// report, when their account is deleted.
export const reports = sqliteTable(
	'reports',
	{
		id: id(),
		reporterId: text('reporter_id').references(() => users.id, { onDelete: 'set null' }),
		targetType: text('target_type', { enum: ['user', 'group', 'shared_course', 'shared_cancel'] }).notNull(),
		targetId: text('target_id').notNull(),
		reason: text('reason').notNull(),
		detail: text('detail'),
		status: text('status', { enum: ['open', 'closed'] })
			.notNull()
			.default('open'),
		createdAt: createdAt()
	},
	(t) => [index('reports_status_idx').on(t.status)]
);

// Screenshot imports waiting for, or back from, the AI. This table is the queue's source of
// truth: Queues messages only say which job to work on and last a day at most.
export const importJobs = sqliteTable(
	'import_jobs',
	{
		id: id(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		timetableId: text('timetable_id')
			.notNull()
			.references(() => timetables.id, { onDelete: 'cascade' }),
		status: text('status', { enum: ['queued', 'processing', 'retry', 'done', 'failed'] })
			.notNull()
			.default('queued'),
		// The cropped screenshot as a JPEG data URL, cleared as soon as it has been read
		image: text('image'),
		// The table was cut into cells and stacked in the browser (import-grid.ts), so it is read another way
		tiled: integer('tiled', { mode: 'boolean' }).notNull().default(false),
		// The term that was showing when the screenshot was sent; the review starts with it chosen
		termId: text('term_id'),
		// The wording of 読み込む前に that was agreed to for this screenshot (IMPORT_CONSENT_VERSION)
		consentVersion: text('consent_version'),
		provider: text('provider', { enum: ['groq', 'workers-ai'] }),
		result: text('result', { mode: 'json' }).$type<import('$lib/import').ImportedCourse[]>(),
		error: text('error'),
		attempts: integer('attempts').notNull().default(0),
		retryAt: integer('retry_at', { mode: 'timestamp_ms' }),
		createdAt: createdAt(),
		finishedAt: integer('finished_at', { mode: 'timestamp_ms' }),
		// When the results were saved to the timetable or put aside
		closedAt: integer('closed_at', { mode: 'timestamp_ms' })
	},
	(t) => [index('import_jobs_user_idx').on(t.userId), index('import_jobs_status_idx').on(t.status)]
);

// Bug reports and requests from the app. The sender is cleared, not the message, when their
// account is deleted.
export const feedback = sqliteTable(
	'feedback',
	{
		id: id(),
		userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
		kind: text('kind', { enum: ['bug', 'request', 'other'] }).notNull(),
		body: text('body').notNull(),
		// Browser, screen and page, attached only if the sender agreed after seeing them
		env: text('env', { mode: 'json' }).$type<Record<string, string>>(),
		// 受付 / 対応中 / 対応済み / 見送り, which the sender sees in 送ったもの
		status: text('status', { enum: ['open', 'doing', 'closed', 'declined'] })
			.notNull()
			.default('open'),
		// A word from the operator, shown to the sender
		reply: text('reply'),
		repliedAt: integer('replied_at', { mode: 'timestamp_ms' }),
		createdAt: createdAt()
	},
	(t) => [
		index('feedback_status_idx').on(t.status),
		// For the daily limit on sending
		index('feedback_user_created_idx').on(t.userId, t.createdAt)
	]
);

// Messages from the contact form (/contact), which works without signing in, so people who
// left or never signed up can reach the operator.
export const contactMessages = sqliteTable(
	'contact_messages',
	{
		id: id(),
		name: text('name').notNull(),
		email: text('email').notNull(),
		body: text('body').notNull(),
		status: text('status', { enum: ['open', 'closed'] })
			.notNull()
			.default('open'),
		createdAt: createdAt()
	},
	(t) => [index('contact_messages_status_idx').on(t.status), index('contact_messages_email_idx').on(t.email, t.createdAt)]
);

// Enrollment checks: a link sent to a university address was opened. One address
// verifies one account at a time. Checks lapse each spring, when students re-confirm.
// `email` is the address as verified; `mailbox` is it without a +tag (mailboxOf in verify.ts),
// so taro+1@ and taro+2@ can't verify two accounts. Null only for checks from before 0030
// whose mailbox another account's check already had.
export const univVerifications = sqliteTable('univ_verifications', {
	userId: text('user_id')
		.primaryKey()
		.references(() => users.id, { onDelete: 'cascade' }),
	universityId: text('university_id')
		.notNull()
		.references(() => universities.id),
	email: text('email').notNull().unique(),
	mailbox: text('mailbox').unique(),
	verifiedAt: integer('verified_at', { mode: 'timestamp_ms' }).notNull(),
	expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull()
});

// Links sent for enrollment checks. id is the SHA-256 of the token in the link.
export const verifyTokens = sqliteTable(
	'verify_tokens',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		universityId: text('university_id').notNull(),
		email: text('email').notNull(),
		expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull()
	},
	(t) => [index('verify_tokens_user_idx').on(t.userId)]
);

// What was just deleted (a memo, a task, an event), kept a few minutes so 元に戻す can put it
// back as it was. `row` is the whole row; old ones go in the daily sweep.
export const undoItems = sqliteTable(
	'undo_items',
	{
		id: id(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		kind: text('kind', { enum: ['note', 'event'] }).notNull(),
		row: text('row', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
		expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull()
	},
	(t) => [index('undo_items_user_idx').on(t.userId)]
);

// Notices from the operator on /status (trouble, maintenance); shown until resolved
export const statusNotes = sqliteTable('status_notes', {
	id: id(),
	level: text('level', { enum: ['info', 'trouble'] }).notNull(),
	body: text('body').notNull(),
	createdAt: createdAt(),
	resolvedAt: integer('resolved_at', { mode: 'timestamp_ms' })
});

// Counts per hour (UTC, YYYY-MM-DDTHH) for how well the service is doing: failures and how
// long things take. Nothing about who: no user, address or URL. Kept 30 days.
export const metrics = sqliteTable(
	'metrics',
	{
		hour: text('hour').notNull(),
		name: text('name').notNull(),
		n: integer('n').notNull().default(0),
		totalMs: integer('total_ms').notNull().default(0)
	},
	(t) => [primaryKey({ columns: [t.hour, t.name] })]
);
