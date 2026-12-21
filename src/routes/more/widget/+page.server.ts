import { error, fail, redirect } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/next';
import { RATE_LIMITED_MESSAGE, isRateLimited } from '$lib/server/rate-limit';
import { WIDGETS_MAX, claimWidget, listWidgets, readCode, unlinkWidget } from '$lib/server/widget';
import type { Actions, PageServerLoad } from './$types';

// ウィジェットとの連携: type in the code a widget shows, or stop one from reading the classes
export const load: PageServerLoad = async ({ locals, url }) => {
	const user = requireUser(locals, url);
	const rows = await listWidgets(locals.db, user.id);
	return {
		widgets: rows.map((r) => ({ id: r.id, linkedAt: r.linkedAt?.getTime() ?? null, lastUsedAt: r.lastUsedAt?.getTime() ?? null }))
	};
};

export const actions: Actions = {
	link: async (event) => {
		const { locals, platform, request } = event;
		if (!locals.user) redirect(303, '/login');
		if (!platform) error(500);
		if (await isRateLimited(event, platform.env.WIDGET_PAIR_LIMITER)) return fail(429, { message: RATE_LIMITED_MESSAGE });
		const code = readCode(String((await request.formData()).get('code') ?? ''));
		if (!code) return fail(400, { message: 'ウィジェットに出ている8桁の数字を入れてください' });
		const result = await claimWidget(locals.db, locals.user.id, code);
		if (result === 'full') return fail(400, { message: `連携できるのは${WIDGETS_MAX}台までです。使っていないものを解除してください` });
		if (result === 'unknown') return fail(400, { message: 'コードが違うか、期限が切れています。ウィジェットの数字を確認してください' });
		return { linked: true };
	},
	unlink: async ({ locals, request }) => {
		if (!locals.user) redirect(303, '/login');
		await unlinkWidget(locals.db, locals.user.id, String((await request.formData()).get('id') ?? ''));
	}
};
