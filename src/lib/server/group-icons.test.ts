// A group's icon: letters and a color, or a photo that only its members get
import { describe, expect, it } from 'vitest';
import { groupIcon, iconOf } from '$lib/icons';
import { groups } from './db/schema';
import { deleteGroup, groupsWithSharers, listMyGroups } from './groups';
import { saveGroupIcon } from './icon';
import { canSeeGroupPhoto, removeGroupPhoto } from './photos';
import { testDatabase } from '../../test/db';

const JPEG = btoa('\xff\xd8\xff photo');

function world() {
	const t = testDatabase();
	for (const id of ['owner', 'member', 'outsider', 'admin']) t.run(`INSERT INTO users (id, email, nickname) VALUES (?, ?, ?)`, id, `${id}@example.test`, id);
	t.run(`INSERT INTO friend_groups (id, name, owner_id, invite_code) VALUES ('g1', '写真部', 'owner', 'CODE')`);
	for (const id of ['owner', 'member']) t.run(`INSERT INTO group_members (group_id, user_id) VALUES ('g1', ?)`, id);
	const icon = async () => (await t.db.select().from(groups).get())!.icon;
	const photos = async () => (await t.db.query.groupPhotos.findMany()).length;
	return { ...t, icon, photos };
}

describe("a group's icon", () => {
	it('is the first character of its name until one is chosen, at an address of its own', () => {
		expect(iconOf(groupIcon({ id: 'g1', name: '写真部', icon: null }))).toMatchObject({ text: '写', photo: null });
		expect(iconOf(groupIcon({ id: 'g1', name: '写真部', icon: { color: 'ai', text: '📷', photo: 5 } }))).toMatchObject({
			text: '📷',
			color: 'ai',
			photo: '/icons/groups/g1?v=5'
		});
	});

	it('keeps the photo when the letters change, and the letters when the photo goes', async () => {
		const t = world();
		await saveGroupIcon(t.db, 'g1', { text: '写', color: 'ai', photo: JPEG });
		const set = await t.icon();
		expect(set).toMatchObject({ text: '写', color: 'ai' });
		expect(set!.photo).toBeGreaterThan(0);

		await saveGroupIcon(t.db, 'g1', { text: '部', color: 'shu', photo: null });
		expect(await t.icon()).toEqual({ text: '部', color: 'shu', photo: set!.photo });
		expect((await listMyGroups(t.db, 'member'))[0].icon?.text).toBe('部');
		expect((await groupsWithSharers(t.db, 'member'))[0].icon?.text).toBe('部');

		await removeGroupPhoto(t.db, 'g1');
		expect(await t.icon()).toEqual({ text: '部', color: 'shu' });
		expect(await t.photos()).toBe(0);

		// Letters saved from a page opened before that don't bring the photo back
		await saveGroupIcon(t.db, 'g1', { text: '写', color: 'ai', photo: null });
		expect(await t.icon()).toEqual({ text: '写', color: 'ai' });
	});

	it('starts from no icon at all', async () => {
		const t = world();
		await saveGroupIcon(t.db, 'g1', { text: '写', color: 'ai', photo: null });
		expect(await t.icon()).toEqual({ text: '写', color: 'ai' });
	});

	it('goes with the group', async () => {
		const t = world();
		await saveGroupIcon(t.db, 'g1', { text: '写', color: 'ai', photo: JPEG });
		await deleteGroup(t.db, 'g1');
		expect(await t.photos()).toBe(0);
	});

	it('shows its photo to members, and to 運営 only while a report about it is open', async () => {
		const t = world();
		const sees = (id: string, role: string | null = null) => canSeeGroupPhoto(t.db, { id, role }, 'g1');
		expect(await sees('member')).toBe(true);
		expect(await sees('outsider')).toBe(false);
		expect(await sees('admin', 'admin')).toBe(false);
		t.run(`INSERT INTO reports (id, reporter_id, target_type, target_id, reason, status) VALUES ('r1', 'member', 'group', 'g1', 'x', 'open')`);
		expect(await sees('admin', 'admin')).toBe(true);
		expect(await sees('outsider')).toBe(false);
		t.run(`UPDATE reports SET status = 'closed'`);
		expect(await sees('admin', 'admin')).toBe(false);
	});
});
