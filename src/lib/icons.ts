// A user's icon is one or two characters on a color. Every color keeps white text at 4.8:1 or more.
export const ICON_COLORS = [
	{ id: 'shu', label: '朱', hex: '#B9502B' },
	{ id: 'ai', label: '藍', hex: '#2F5F99' },
	{ id: 'murasaki', label: '紫', hex: '#7A4E96' },
	{ id: 'midori', label: '緑', hex: '#3E7A4E' },
	{ id: 'aomidori', label: '青緑', hex: '#2B7472' },
	{ id: 'beni', label: '紅', hex: '#A3405F' },
	{ id: 'yamabuki', label: '山吹', hex: '#8A6414' },
	{ id: 'cha', label: '茶', hex: '#6E5A48' },
	{ id: 'sumi', label: '墨', hex: '#4A443C' }
] as const;

export type IconColor = (typeof ICON_COLORS)[number]['id'];

export const ICON_TEXT_MAX = 2;
export const NICKNAME_MAX = 20;

// Characters as people see them. Text with nothing that joins characters together (emoji
// sequences, flags, combining marks, CR LF) splits by code point; the segmenter, which takes
// about 9ms of a fresh Worker to set up, is made only for the rest.
const JOINS = /[\r‍︎️⃣ᄀ-ᇿ\p{M}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]/u;
let graphemes: Intl.Segmenter | undefined;

export function splitGraphemes(text: string) {
	if (!JOINS.test(text)) return [...text];
	graphemes ??= new Intl.Segmenter('ja', { granularity: 'grapheme' });
	return [...graphemes.segment(text)].map((s) => s.segment);
}

// Spaces, control characters and marks with nothing to sit on show as nothing.
const INVISIBLE = /^[\p{White_Space}\p{Cc}\p{Cf}\p{M}]+$/u;
const VISIBLE = /[^\p{White_Space}\p{Cc}\p{Cf}\p{M}]/u;

/** 1〜2 characters that can all be seen */
export function isIconText(text: string) {
	const chars = splitGraphemes(text);
	// Graphemes can be long (family emoji), so the code units are capped too.
	return chars.length > 0 && chars.length <= ICON_TEXT_MAX && text.length <= 16 && !chars.some((c) => INVISIBLE.test(c));
}

/** Up to NICKNAME_MAX characters with something to see, and no control characters */
export function isNickname(text: string) {
	return [...text].length <= NICKNAME_MAX && VISIBLE.test(text) && !/\p{Cc}/u.test(text);
}

export function isIconColor(id: string): id is IconColor {
	return ICON_COLORS.some((c) => c.id === id);
}

// People who haven't picked a color get one from their id, so it stays the same.
function colorFor(id: string) {
	let hash = 0;
	for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
	return ICON_COLORS[hash % ICON_COLORS.length];
}

export type IconSource = {
	id: string;
	nickname: string | null;
	icon: { color: string; text: string; photo?: number } | null;
	// A group's icon: a rounded square, so it isn't taken for a person, and its photo is elsewhere
	group?: boolean;
};

/** A group as something with an icon, for UserIcon and iconOf */
export const groupIcon = (g: { id: string; name: string; icon: IconSource['icon'] }): IconSource => ({
	id: g.id,
	nickname: g.name,
	icon: g.icon,
	group: true
});

/** The icon's color and text, and the photo's address when there is one (the text stays for when it can't load). */
export function iconOf(user: IconSource) {
	const color = user.icon && isIconColor(user.icon.color) ? ICON_COLORS.find((c) => c.id === user.icon!.color)! : colorFor(user.id);
	const text = user.icon?.text || splitGraphemes(user.nickname?.trim() || '?')[0];
	const photo = user.icon?.photo ? photoUrl(user.id, user.icon.photo, user.group) : null;
	return { color: color.id, hex: color.hex, text, photo };
}

// Versioned, so the browser keeps it until the photo changes
export const photoUrl = (id: string, version: number, group = false) => `/icons/${group ? 'groups/' : ''}${id}?v=${version}`;

// Made in the browser: square, this many pixels a side, as JPEG
export const PHOTO_SIZE = 256;
export const PHOTO_MAX_BYTES = 80_000;
