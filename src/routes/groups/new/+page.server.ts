import { fail, redirect } from '@sveltejs/kit';
import { GROUPS_A_DAY, GROUPS_OWNED_MAX, GROUP_NAME_MAX, createGroup, readGroupName } from '$lib/server/groups';
import { readIcon, saveGroupIcon } from '$lib/server/icon';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (!locals.user) redirect(303, '/login');
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/login');
		const form = await request.formData();
		const name = readGroupName(form.get('name'));
		if (!name) return fail(400, { message: `グループの名前は1〜${GROUP_NAME_MAX}文字で入れてください` });
		// Only when one was chosen; until then the icon follows the name
		const icon = form.has('text') ? readIcon(form) : null;
		if (icon && 'message' in icon) return fail(400, { message: icon.message });
		const made = await createGroup(locals.db, locals.user.id, name);
		if ('limit' in made) {
			return fail(429, {
				message:
					made.limit === 'owned'
						? `作ったグループは${GROUPS_OWNED_MAX}個までです。使わないグループを消してから作ってください`
						: `グループは1日${GROUPS_A_DAY}個まで作れます。明日またやり直してください`
			});
		}
		if (icon) await saveGroupIcon(locals.db, { id: made.id, icon: null }, icon);
		redirect(303, `/groups/${made.id}`);
	}
};
