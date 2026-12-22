import { fail, redirect } from '@sveltejs/kit';
import { takeNext } from '$lib/server/auth/next';
import { presetsFor, readDays, readShape, saveTimetableShape, thisYear, timetableSettings } from '$lib/server/setup';
import { findOrCreateUniversity, listUniversities, verifiableNames } from '$lib/server/universities';
import { verifyBySignIn } from '$lib/server/verify';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) redirect(303, '/login');
	if (!locals.user.nickname) redirect(303, '/welcome');
	const year = thisYear();
	const [list, settings, verifiable] = await Promise.all([
		listUniversities(locals.db),
		timetableSettings(locals.db, locals.user, year),
		verifiableNames(locals.db)
	]);
	return {
		year,
		universities: list.map((u) => u.name),
		// The universities that take 在籍確認, for what the hint under 大学 says
		verifiable,
		presets: presetsFor(list, year),
		...settings,
		days: locals.user.daysShown
	};
};

export const actions: Actions = {
	default: async ({ request, locals, cookies }) => {
		if (!locals.user) redirect(303, '/login');
		const form = await request.formData();
		const shape = readShape(form);
		if ('message' in shape) return fail(400, { message: shape.message });
		const days = readDays(form);
		if (!days) return fail(400, { message: '入力を読み取れませんでした。もう一度やり直してください' });

		const name = String(form.get('university') ?? '').trim();
		const university = name ? await findOrCreateUniversity(locals.db, name, locals.user.id) : null;
		if (name && !university) return fail(400, { message: '大学名を40文字までで入れてください' });

		await saveTimetableShape(
			locals.db,
			locals.user,
			thisYear(),
			{ ...shape, universityId: university?.id ?? null },
			{ daysShown: days, setupAt: new Date() }
		);
		// A university whose enrollment can be checked is offered it first (it goes on to `next`).
		// Signed up (or in with Google) on its address just now, it is done here and the page only says so.
		if (university?.emailDomains.length) {
			const done = await verifyBySignIn(locals.db, locals.user, university);
			redirect(303, done ? '/setup/verify?done' : '/setup/verify');
		}
		redirect(303, takeNext(cookies) ?? '/');
	}
};
