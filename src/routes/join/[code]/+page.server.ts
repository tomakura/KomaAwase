import { error, fail, redirect } from '@sveltejs/kit';
import { rememberNext, requireUser } from '$lib/server/auth/next';
import type { UserIcon } from '$lib/server/db/schema';
import { readCode } from '$lib/server/friends';
import {
	cancelRequest,
	findGroupByInvite,
	inviteClosed,
	isBanned,
	joinGroup,
	loadGroup,
	managerIds,
	membership,
	memberCount,
	otherMembers,
	requestOf,
	requestToJoin,
	returnInvite,
	useInvite
} from '$lib/server/groups';
import { INVITE_CLOSED, readShareChoice } from '$lib/sharing';
import { notifyLater } from '$lib/server/notify';
import { groupCard } from '$lib/share-card';
import { groupIcon, iconOf } from '$lib/icons';
import type { Actions, PageServerLoad } from './$types';

async function invited(db: App.Locals['db'], code: string) {
	const valid = readCode(code);
	const group = valid ? await findGroupByInvite(db, valid) : undefined;
	if (!group) error(404, 'この招待リンクは使えません。作り直されたか、間違っているかもしれません');
	return group;
}

// The group's color and letters. Whether it has a photo stays out: that is for the members.
function lettersOf(group: { id: string; name: string; icon: UserIcon | null }) {
	const { hex, text } = iconOf(groupIcon(group));
	return { hex, text };
}

// A group invite: what the group is, and whether to show one's timetable to it. A group that
// needs approval takes a request instead; someone the owner made leave can't come back. Signed
// out (or a link preview's crawler), only the group's name and a way to sign in; not even that
// once the invite is used up or past its date.
export const load: PageServerLoad = async ({ locals, params, url, cookies }) => {
	if (!locals.user) {
		const group = await invited(locals.db, params.code);
		const closed = inviteClosed(group);
		if (closed) return { guest: true as const, name: null, icon: null, closed };
		return { guest: true as const, name: group.name, icon: lettersOf(group), closed, card: groupCard(group.name) };
	}
	const me = requireUser(locals, url);
	if (!me.setupAt) {
		rememberNext(cookies, url.pathname);
		redirect(303, '/');
	}
	const group = await invited(locals.db, params.code);
	if (await membership(locals.db, group.id, me.id)) redirect(303, `/groups/${group.id}`);
	const [members, banned, request] = await Promise.all([
		memberCount(locals.db, group.id),
		isBanned(locals.db, group.id, me.id),
		requestOf(locals.db, group.id, me.id)
	]);
	return { guest: false as const, card: groupCard(group.name), name: group.name, icon: lettersOf(group), members, approval: group.approval, banned, requested: !!request, closed: inviteClosed(group) };
};

export const actions: Actions = {
	join: async ({ locals, params, url, request, platform }) => {
		const me = requireUser(locals, url);
		const group = await invited(locals.db, params.code);
		if (await isBanned(locals.db, group.id, me.id)) return fail(403, { message: 'この招待からは参加できません。招待した人に確認してください。' });
		const share = readShareChoice((await request.formData()).get('share')) ?? 'all';
		// Asking again, or joining from a request made before, doesn't take another use of the invite
		const asked = !!(await requestOf(locals.db, group.id, me.id));
		if (!asked && !(await useInvite(locals.db, group.id, group.inviteCode))) {
			return fail(400, { message: INVITE_CLOSED[inviteClosed(group) ?? 'used'] });
		}
		// Joining straight in from a request left from when the group needed approval: the use it
		// took still counts, but not once the invite is past its date
		if (asked && !group.approval && inviteClosed(group) === 'expired') {
			return fail(400, { message: INVITE_CLOSED.expired });
		}
		if (group.approval) {
			await requestToJoin(locals.db, group.id, me.id, share);
			if (!asked) {
				notifyLater(platform, locals.db, await managerIds(locals.db, group.id), 'groupRequest', {
					title: `${me.nickname ?? '誰か'}さんが「${group.name}」に参加を申請しました`,
					url: `/groups/${group.id}`,
					tag: `group-request-${group.id}`
				});
			}
			return { requested: true };
		}
		const joined = await joinGroup(locals.db, group.id, me.id, share);
		if (joined !== 'joined' && !asked) await returnInvite(locals.db, group.id, group.inviteCode);
		if (joined === 'full') return fail(400, { message: 'このグループは定員に達しています' });
		// A request left from when the group needed approval
		await cancelRequest(locals.db, group.id, me.id);
		if (joined === 'joined') {
			notifyLater(platform, locals.db, await otherMembers(locals.db, group.id, me.id), 'groupJoin', {
				title: `${me.nickname ?? '誰か'}さんが「${group.name}」に参加しました`,
				url: `/groups/${group.id}`,
				tag: `group-${group.id}`
			});
		}
		// A member can't be missing here, but a group deleted in between would be.
		if (!(await loadGroup(locals.db, group.id, me.id))) error(404, 'グループが見つかりません');
		redirect(303, `/groups/${group.id}`);
	},
	cancel: async ({ locals, params, url }) => {
		const me = requireUser(locals, url);
		const group = await invited(locals.db, params.code);
		await cancelRequest(locals.db, group.id, me.id);
		return { cancelled: true };
	}
};
