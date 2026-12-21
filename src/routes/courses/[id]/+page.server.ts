import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { and, count, eq } from 'drizzle-orm';
import { courseAbsences, courseNotes } from '$lib/server/db/schema';
import { requireUser } from '$lib/server/auth/next';
import { findOwnedCourse, keepBeforeChanges, loadCourse, markSharedSeen } from '$lib/server/courses';
import { USER_QUOTA_BYTES, deleteFile, filesEnabled, listFiles, usedBytes } from '$lib/server/files';
import { reportCancellation, reportedDates, sharedCancellations } from '$lib/server/cancellations';
import { addMove, deleteMove, parseMove } from '$lib/server/calendar';
import { addEvent, listCourseEvents, parseEvent } from '$lib/server/plans';
import { deleteEventKept, deleteNoteKept } from '$lib/server/undo';
import { addNote, addWeeklyTask, deleteNote, orderMemoIds, parseNote, parseRepeat, setStepDone, setTaskDone, updateNote } from '$lib/server/notes';
import { isDate, tokyoTime } from '$lib/time';
import { WHOLE_DAY } from '$lib/courses';
import { sharedAccess } from '$lib/server/verify';
import type { Actions, PageServerLoad } from './$types';

// How many absences a course keeps, and periods one day can add
const ABSENCES_MAX = 200;
const ABSENCE_PERIODS_MAX = 10;

export const load: PageServerLoad = async ({ locals, params, url, platform }) => {
	// Opened from a widget or a notification while signed out: back here after signing in
	const user = requireUser(locals, url);
	const [loaded, files, used, courseEvents] = await Promise.all([
		loadCourse(locals.db, user.id, params.id),
		listFiles(locals.db, params.id),
		usedBytes(locals.db, user.id),
		listCourseEvents(locals.db, params.id)
	]);
	if (!loaded) error(404, '授業が見つかりません');
	// The みんなの授業データ page is for people with an enrollment check
	const shareable = loaded.shared ? (await sharedAccess(locals.db, user.id, loaded.timetable.universityId)) === 'ok' : false;
	const today = tokyoTime(Date.now()).date;
	// What others syncing this class have marked as cancelled, apart from days already marked here
	const synced = loaded.course.syncMode === 'synced' ? loaded.shared : null;
	const [votes, reported] = synced
		? await Promise.all([
				sharedCancellations(locals.db, user.id, [synced.id], today),
				reportedDates(locals.db, user.id, synced.id)
			])
		: [[], []];
	const own = new Set(loaded.notes.filter((n) => n.kind === 'cancel').map((n) => n.date));
	return {
		...loaded,
		sharedCancels: votes
			.filter((v) => !own.has(v.date))
			.map((v) => ({ date: v.date, n: v.n, reported: reported.includes(v.date) }))
			.sort((a, b) => a.date.localeCompare(b.date)),
		shareable,
		files,
		events: courseEvents,
		usedBytes: used,
		quotaBytes: USER_QUOTA_BYTES,
		filesEnabled: !!platform && filesEnabled(platform.env),
		today,
		termParam: url.searchParams.get('term')
	};
};

async function ownCourse({ locals, params }: RequestEvent<{ id: string }>) {
	if (!locals.user) redirect(303, '/login');
	if (!(await findOwnedCourse(locals.db, locals.user.id, params.id))) error(404, '授業が見つかりません');
	return params.id;
}

export const actions: Actions = {
	note: async (event) => {
		const courseId = await ownCourse(event);
		const form = await event.request.formData();
		const parsed = parseNote(form);
		if ('message' in parsed) return fail(400, { message: parsed.message });
		const repeat = parseRepeat(form, parsed.note);
		if ('message' in repeat) return fail(400, { message: repeat.message });
		if (repeat.until && parsed.note.kind === 'task') await addWeeklyTask(event.locals.db, courseId, parsed.note, repeat.until);
		else await addNote(event.locals.db, courseId, parsed.note);
		return { added: true };
	},
	// Marks the day as cancelled here too, as others syncing the class have
	adoptCancel: async (event) => {
		const courseId = await ownCourse(event);
		const date = String((await event.request.formData()).get('date') ?? '');
		if (!isDate(date)) return fail(400, { message: '日付を確認してください' });
		const has = await event.locals.db
			.select({ id: courseNotes.id })
			.from(courseNotes)
			.where(and(eq(courseNotes.courseId, courseId), eq(courseNotes.kind, 'cancel'), eq(courseNotes.date, date)))
			.get();
		if (!has) await addNote(event.locals.db, courseId, { kind: 'cancel', date, body: '' });
	},
	reportCancel: async (event) => {
		const courseId = await ownCourse(event);
		const date = String((await event.request.formData()).get('date') ?? '');
		if (!isDate(date)) return fail(400, { message: '日付を確認してください' });
		const loaded = await loadCourse(event.locals.db, event.locals.user!.id, courseId);
		if (loaded?.course.syncMode !== 'synced' || !loaded.shared) error(404, '授業が見つかりません');
		await reportCancellation(event.locals.db, event.locals.user!.id, loaded.shared.id, date);
	},
	// An event of this class (an exam, say); it also shows in the 予定 tab
	event: async (event) => {
		const courseId = await ownCourse(event);
		const form = await event.request.formData();
		form.set('courseId', courseId);
		const parsed = parseEvent(form);
		if ('message' in parsed) return fail(400, { message: parsed.message });
		await addEvent(event.locals.db, event.locals.user!.id, parsed.event);
		return { added: true };
	},
	// The class held once on another day or in another period
	move: async (event) => {
		const courseId = await ownCourse(event);
		const loaded = await loadCourse(event.locals.db, event.locals.user!.id, courseId);
		if (!loaded) error(404, '授業が見つかりません');
		const parsed = parseMove(await event.request.formData(), loaded.periods.map((p) => p.number));
		if ('message' in parsed) return fail(400, { message: parsed.message });
		if (!(await addMove(event.locals.db, courseId, parsed.move))) return fail(400, { message: '振替が多すぎます。済んだものを消してください' });
		return { added: true };
	},
	removeMove: async (event) => {
		const courseId = await ownCourse(event);
		await deleteMove(event.locals.db, courseId, String((await event.request.formData()).get('id') ?? ''));
	},
	removeEvent: async (event) => {
		await ownCourse(event);
		const form = await event.request.formData();
		return { undo: await deleteEventKept(event.locals.db, event.locals.user!.id, String(form.get('id') ?? '')) };
	},
	// A day missed, today or before, with the periods missed (none: the whole day, for a day
	// the class has no slot). A period already recorded stays one
	absent: async (event) => {
		const courseId = await ownCourse(event);
		const form = await event.request.formData();
		const date = String(form.get('date') ?? '') || tokyoTime(Date.now()).date;
		if (!isDate(date) || date > tokyoTime(Date.now()).date) return fail(400, { message: '欠席した日を確認してください' });
		const periods = [...new Set(form.getAll('period').map(Number))];
		if (periods.length > ABSENCE_PERIODS_MAX || periods.some((p) => !Number.isInteger(p) || p < 0 || p > 20)) {
			return fail(400, { message: '時限を確認してください' });
		}
		const { n } = (await event.locals.db.select({ n: count() }).from(courseAbsences).where(eq(courseAbsences.courseId, courseId)).get()) ?? { n: 0 };
		if (n + Math.max(1, periods.length) > ABSENCES_MAX) return fail(400, { message: '欠席の記録が多すぎます。古いものを消してください' });
		const insert = event.locals.db
			.insert(courseAbsences)
			.values((periods.length ? periods : [WHOLE_DAY]).map((period) => ({ courseId, date, period })))
			.onConflictDoNothing();
		// Periods of a day recorded as a whole take its place, so the day isn't counted twice
		if (periods.length) {
			await event.locals.db.batch([
				event.locals.db
					.delete(courseAbsences)
					.where(and(eq(courseAbsences.courseId, courseId), eq(courseAbsences.date, date), eq(courseAbsences.period, WHOLE_DAY))),
				insert
			]);
		} else {
			// A day with periods recorded is already counted
			const had = await event.locals.db
				.select({ id: courseAbsences.id })
				.from(courseAbsences)
				.where(and(eq(courseAbsences.courseId, courseId), eq(courseAbsences.date, date)))
				.get();
			if (had) return fail(400, { message: 'この日はもう記録しています' });
			await insert;
		}
		return { added: true };
	},
	removeAbsence: async (event) => {
		const courseId = await ownCourse(event);
		const form = await event.request.formData();
		await event.locals.db
			.delete(courseAbsences)
			.where(and(eq(courseAbsences.id, String(form.get('id'))), eq(courseAbsences.courseId, courseId)));
	},
	edit: async (event) => {
		const courseId = await ownCourse(event);
		const form = await event.request.formData();
		const parsed = parseNote(form);
		if ('message' in parsed) return fail(400, { message: parsed.message, editing: String(form.get('id')) });
		await updateNote(event.locals.db, courseId, String(form.get('id')), parsed.note);
		return { edited: true };
	},
	order: async (event) => {
		const courseId = await ownCourse(event);
		const ids = (await event.request.formData()).getAll('id').map(String).slice(0, 500);
		await orderMemoIds(event.locals.db, courseId, ids);
		return { ordered: true };
	},
	done: async (event) => {
		const courseId = await ownCourse(event);
		const form = await event.request.formData();
		await setTaskDone(event.locals.db, courseId, String(form.get('id')), form.get('done') === 'on');
	},
	step: async (event) => {
		const courseId = await ownCourse(event);
		const form = await event.request.formData();
		await setStepDone(event.locals.db, courseId, String(form.get('id')), Number(form.get('index')), form.get('done') === 'on');
	},
	remove: async (event) => {
		const courseId = await ownCourse(event);
		const form = await event.request.formData();
		// A weekly homework's copies from this one on go together, without 元に戻す
		if (form.get('later') === 'on') {
			await deleteNote(event.locals.db, courseId, String(form.get('id')), true);
			return;
		}
		return { undo: await deleteNoteKept(event.locals.db, event.locals.user!.id, courseId, String(form.get('id'))) };
	},
	// 確認した on the shared course's changes
	seenShared: async (event) => {
		const courseId = await ownCourse(event);
		await markSharedSeen(event.locals.db, courseId);
	},
	// 自分用に切り替える: stops syncing, with the values from before the changes
	keepBefore: async (event) => {
		const courseId = await ownCourse(event);
		await keepBeforeChanges(event.locals.db, event.locals.user!.id, courseId);
	},
	removeFile: async (event) => {
		const courseId = await ownCourse(event);
		if (!event.platform) error(500);
		const form = await event.request.formData();
		try {
			await deleteFile(event.platform.env, event.locals.db, courseId, String(form.get('id')));
		} catch (e) {
			console.error('file delete failed', e);
			return fail(502, { message: '資料を消せませんでした。時間をおいてもう一度やり直してください' });
		}
	}
};
