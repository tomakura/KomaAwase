import { and, eq, sql } from 'drizzle-orm';
import { PHOTO_MAX_BYTES, iconOf } from '$lib/icons';
import type { Db } from './db';
import { groupMembers, groupPhotos, groups, reports, userPhotos, users, type UserIcon } from './db/schema';

const PREFIX = 'data:image/jpeg;base64,';

/** The base64 of a JPEG the icon page sent, or null when it isn't one or is too big */
export function photoFromDataUrl(value: string) {
	if (!value.startsWith(PREFIX)) return null;
	const base64 = value.slice(PREFIX.length);
	if ((base64.length * 3) / 4 > PHOTO_MAX_BYTES + 3 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
	let bytes: string;
	try {
		bytes = atob(base64);
	} catch {
		return null;
	}
	// A JPEG starts with FF D8 FF
	if (bytes.charCodeAt(0) !== 0xff || bytes.charCodeAt(1) !== 0xd8 || bytes.charCodeAt(2) !== 0xff) return null;
	return base64;
}

type Owner = { id: string; nickname: string | null; icon: UserIcon | null };

// The letters and color stay, for while the photo loads or if it can't
function lettersOf(user: Owner) {
	const { color, text } = iconOf(user);
	return { color, text };
}

export async function setPhoto(db: Db, user: Owner, base64: string, letters = lettersOf(user)) {
	const now = new Date();
	await db.batch([
		db
			.insert(userPhotos)
			.values({ userId: user.id, jpeg: base64, updatedAt: now })
			.onConflictDoUpdate({ target: userPhotos.userId, set: { jpeg: base64, updatedAt: now } }),
		db
			.update(users)
			.set({ icon: { ...letters, photo: now.getTime() } })
			.where(eq(users.id, user.id))
	]);
}

export async function removePhoto(db: Db, user: Owner) {
	await db.batch([
		db.delete(userPhotos).where(eq(userPhotos.userId, user.id)),
		db
			.update(users)
			.set({ icon: user.icon ? lettersOf(user) : null })
			.where(eq(users.id, user.id))
	]);
}

export async function setGroupPhoto(db: Db, groupId: string, base64: string, letters: { color: string; text: string }) {
	const now = new Date();
	await db.batch([
		db
			.insert(groupPhotos)
			.values({ groupId, jpeg: base64, updatedAt: now })
			.onConflictDoUpdate({ target: groupPhotos.groupId, set: { jpeg: base64, updatedAt: now } }),
		db
			.update(groups)
			.set({ icon: { ...letters, photo: now.getTime() } })
			.where(eq(groups.id, groupId))
	]);
}

/** The letters and color stay (they are always saved with a photo) */
export async function removeGroupPhoto(db: Db, groupId: string) {
	await db.batch([
		db.delete(groupPhotos).where(eq(groupPhotos.groupId, groupId)),
		db
			.update(groups)
			.set({ icon: sql`json_remove(${groups.icon}, '$.photo')` })
			.where(eq(groups.id, groupId))
	]);
}

/** Who gets a group's photo: its members, and 運営 while a report about the group is open */
export async function canSeeGroupPhoto(db: Db, viewer: { id: string; role: string | null }, groupId: string) {
	const member = await db
		.select({ userId: groupMembers.userId })
		.from(groupMembers)
		.where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, viewer.id)))
		.get();
	if (member || viewer.role !== 'admin') return !!member;
	const reported = await db
		.select({ id: reports.id })
		.from(reports)
		.where(and(eq(reports.targetType, 'group'), eq(reports.targetId, groupId), eq(reports.status, 'open')))
		.get();
	return !!reported;
}

/** The answer to a request for an icon photo */
export function photoResponse(request: Request, row: { jpeg: string; updatedAt: Date }) {
	const headers = {
		'cache-control': 'private, no-cache',
		etag: `"${row.updatedAt.getTime()}"`,
		vary: 'cookie',
		'x-content-type-options': 'nosniff'
	};
	if (request.headers.get('if-none-match') === headers.etag) return new Response(null, { status: 304, headers });
	const bytes = Uint8Array.from(atob(row.jpeg), (c) => c.charCodeAt(0));
	return new Response(bytes, { headers: { ...headers, 'content-type': 'image/jpeg' } });
}
