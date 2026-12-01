// How many lines of a timetable cell's title fit beside the rest of the cell (the time left, the
// room, a label), up to `max`: the title is cut there with an ellipsis (--lines) instead of
// halfway through a line.
export function fitLines(node: HTMLElement, max = 3) {
	const cell = node.parentElement;
	if (!cell) return;
	function fit() {
		if (!cell) return;
		const style = getComputedStyle(cell);
		let room = cell.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
		const others = [...cell.children].filter(
			(c): c is HTMLElement => c !== node && c instanceof HTMLElement && getComputedStyle(c).position !== 'absolute'
		);
		for (const c of others) room -= c.offsetHeight;
		room -= others.length * (parseFloat(style.rowGap) || 0);
		const line = parseFloat(getComputedStyle(node).lineHeight);
		if (!line) return;
		node.style.setProperty('--lines', String(Math.max(1, Math.min(max, Math.floor((room + 0.5) / line)))));
	}
	const resized = new ResizeObserver(fit);
	resized.observe(cell);
	// A label or the time left coming or going leaves the cell its size
	const changed = new MutationObserver(fit);
	changed.observe(cell, { childList: true });
	fit();
	return {
		destroy() {
			resized.disconnect();
			changed.disconnect();
		}
	};
}
