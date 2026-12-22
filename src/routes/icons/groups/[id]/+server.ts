import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { groupPhotos } from '$lib/server/db/schema';
import { canSeeGroupPhoto, photoResponse } from '$lib/server/photos';
import type { RequestHandler } from './$types';

// A group's icon photo, for its members; asked for and answered as a person's (../../[id])
export const GET: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user || !(await canSeeGroupPhoto(locals.db, locals.user, params.id))) error(404, 'Not found');
	const row = await locals.db
		.select({ jpeg: groupPhotos.jpeg, updatedAt: groupPhotos.updatedAt })
		.from(groupPhotos)
		.where(eq(groupPhotos.groupId, params.id))
		.get();
	if (!row) error(404, 'Not found');
	return photoResponse(request, row);
};
