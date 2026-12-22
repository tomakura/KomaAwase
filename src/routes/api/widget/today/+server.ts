import { json } from '@sveltejs/kit';
import { widgetDays, widgetOwner } from '$lib/server/widget';
import type { RequestHandler } from './$types';

const headers = { 'cache-control': 'private, no-store' };

// Read by the widget with its own token. A signed-in browser's cookie is no use here.
export const GET: RequestHandler = async ({ locals, request }) => {
	const token = /^Bearer ([\w-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1];
	const owner = token ? await widgetOwner(locals.db, token) : null;
	if (!owner) return json({ status: 'unlinked' }, { status: 401, headers });
	if (owner === 'pending') return json({ status: 'pending' }, { status: 202, headers });
	return json({ status: 'ok', ...(await widgetDays(locals.db, owner.userId)) }, { headers });
};
