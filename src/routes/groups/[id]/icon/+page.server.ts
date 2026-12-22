import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { requireUser } from '$lib/server/auth/next';
import { isManager, loadGroup } from '$lib/server/groups';
import { readIcon, saveGroupIcon } from '$lib/server/icon';
import { removeGroupPhoto } from '$lib/server/photos';
import type { Actions, PageServerLoad } from './$types';

// The group's icon: its owner's and admins' to choose
async function managed({ locals, params, url }: Pick<RequestEvent<{ id: string }>, 'locals' | 'params' | 'url'>) {
	const me = requireUser(locals, url);
	const loaded = await loadGroup(locals.db, params.id, me.id);
	if (!loaded) error(404, 'グループが見つかりません');
	if (!isManager(loaded.group, loaded.members.find((m) => m.id === me.id)!)) error(403, 'グループの管理者だけができます');
	return loaded.group;
}

export const load: PageServerLoad = async (event) => {
	const { id, name, icon } = await managed(event);
	return { group: { id, name, icon } };
};

export const actions: Actions = {
	save: async (event) => {
		const group = await managed(event);
		const icon = readIcon(await event.request.formData());
		if ('message' in icon) return fail(400, { message: icon.message });
		await saveGroupIcon(event.locals.db, group.id, icon);
		redirect(303, `/groups/${group.id}`);
	},
	removePhoto: async (event) => {
		const group = await managed(event);
		await removeGroupPhoto(event.locals.db, group.id);
		return { removed: true };
	}
};
