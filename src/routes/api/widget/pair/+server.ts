import { error, json } from '@sveltejs/kit';
import { RATE_LIMITED_MESSAGE, isRateLimited } from '$lib/server/rate-limit';
import { startPairing } from '$lib/server/widget';
import type { RequestHandler } from './$types';

// A widget starting out: its token, and the code to type in at その他 → ウィジェットとの連携
export const POST: RequestHandler = async (event) => {
	if (!event.platform) error(500);
	// Anyone can call this and each call stores a row, so cap it per IP.
	if (await isRateLimited(event, event.platform.env.WIDGET_PAIR_LIMITER)) error(429, RATE_LIMITED_MESSAGE);
	const { token, code, expiresAt } = await startPairing(event.locals.db);
	return json({ token, code, expiresAt: expiresAt.getTime() }, { headers: { 'cache-control': 'no-store' } });
};
