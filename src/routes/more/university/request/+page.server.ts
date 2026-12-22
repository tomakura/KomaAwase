import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { requireUser, safeNext } from '$lib/server/auth/next';
import { universities } from '$lib/server/db/schema';
import { thisYear, timetableSettings } from '$lib/server/setup';
import { currentTimetable } from '$lib/server/timetable';
import { REQUEST_NOTE_MAX, sendUniversityRequest } from '$lib/server/universities';
import type { Db } from '$lib/server/db';
import type { Actions, PageServerLoad } from './$types';

// この大学の対応を申請: asks the admin to open 在籍確認 for the person's university (the one in
// 大学, as this year's timetable has it)
async function myUniversity(db: Db, user: NonNullable<App.Locals['user']>, known: App.Locals['timetable']) {
	const timetable = await currentTimetable(db, user, known);
	const { universityName } = await timetableSettings(db, user, thisYear(), timetable);
	if (!universityName) return null;
	return (
		(await db
			.select({ name: universities.name, domains: universities.emailDomains })
			.from(universities)
			.where(eq(universities.name, universityName))
			.get()) ?? null
	);
}

export const load: PageServerLoad = async ({ locals, url }) => {
	const me = requireUser(locals, url);
	const university = await myUniversity(locals.db, me, locals.timetable);
	if (!university) redirect(303, '/more/university');
	return {
		university: { name: university.name, supported: university.domains.length > 0 },
		from: safeNext(url.searchParams.get('from')) ?? '/more/university',
		noteMax: REQUEST_NOTE_MAX
	};
};

export const actions: Actions = {
	default: async ({ locals, url, request }) => {
		const me = requireUser(locals, url);
		const university = await myUniversity(locals.db, me, locals.timetable);
		if (!university) redirect(303, '/more/university');
		if (university.domains.length) return fail(409, { message: 'この大学は在籍確認に対応しています' });
		const form = await request.formData();
		// The university was changed in another tab after this page was opened
		if (form.get('university') !== university.name) {
			return fail(409, { message: '大学が変わりました。もう一度開き直してください' });
		}
		const failed = await sendUniversityRequest(locals.db, me.id, university, {
			domain: String(form.get('domain') ?? ''),
			note: String(form.get('note') ?? '')
		});
		if (failed) return fail(failed.status, { message: failed.message });
		return { sent: true };
	}
};
