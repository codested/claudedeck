import octicons from "@primer/octicons";

const SIZE = 144;
const FONT = `font-family="Helvetica Neue, Helvetica, Arial" `;

// The session open in Claude Desktop shows its state as the background; every other session keeps
// a dark background and shows its state as a border.
const ACTIVE_BACKGROUNDS = { idle: "#34343a", working: "#1d4f91", needsYou: "#5a3d06", unseen: "#5a3d06", error: "#6b2222" };
const INACTIVE_BACKGROUND = "#141416";
const BORDERS = { working: "#2f81f7", needsYou: "#e3a008", unseen: "#e3a008", error: "#f85149" };

const CLAY = "#d97757";
const TEAL = "#1fb5b5";

const PR_COLORS = { draft: "#8b949e", ready: "#3fb950", building: "#d29922", failing: "#f85149", merged: "#a371f7" };

/** 0..1..0 over `period` frames, for anything that breathes while it is pending. */
const breathe = (frame, period = 12) => 0.5 - 0.5 * Math.cos((2 * Math.PI * frame) / period);

function mix(a, b, t) {
	const channel = (hex, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
	return `#${[0, 1, 2].map((i) => Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t).toString(16).padStart(2, "0")).join("")}`;
}

function octicon(name, x, y, size, color, opacity = 1) {
	const heights = octicons[name].heights;
	const native = heights[16] ? 16 : Number(Object.keys(heights)[0]);
	return `<g transform="translate(${x} ${y}) scale(${size / native})" fill="${color}" opacity="${opacity}">${heights[native].path}</g>`;
}

/** Claude's spark: rays of two lengths around a point. */
function claudeSpark(cx, cy, r, color) {
	const rays = [];
	for (let i = 0; i < 12; i++) {
		const angle = (i * Math.PI) / 6;
		const length = i % 2 ? r * 0.72 : r;
		rays.push(`<line x1="${cx}" y1="${cy}" x2="${(cx + Math.cos(angle) * length).toFixed(1)}" y2="${(cy + Math.sin(angle) * length).toFixed(1)}"/>`);
	}
	return `<g stroke="${color}" stroke-width="${(r / 3.2).toFixed(1)}" stroke-linecap="round">${rays.join("")}</g>`;
}

function escapeXml(text) {
	return text.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]);
}

function wrap(text, width, maxLines) {
	const lines = [];
	let line = "";
	for (const word of text.split(/\s+/).filter(Boolean)) {
		const candidate = line ? `${line} ${word}` : word;
		if (candidate.length <= width) line = candidate;
		else {
			if (line) lines.push(line);
			line = word.length > width ? `${word.slice(0, width - 1)}…` : word;
		}
	}
	if (line) lines.push(line);
	if (lines.length > maxLines) {
		lines.length = maxLines;
		lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, width - 1)}…`;
	}
	return lines;
}

function textBlock(lines, centerY, size, color) {
	const lineHeight = size * 1.15;
	const top = centerY - ((lines.length - 1) * lineHeight) / 2;
	return lines
		.map((l, i) => `<text x="72" y="${top + i * lineHeight}" font-size="${size}" fill="${color}" text-anchor="middle" dominant-baseline="middle" ${FONT}>${escapeXml(l)}</text>`)
		.join("");
}

/** A band of light sweeping diagonally across the background while the open session works. */
function sheen(frame) {
	const p = ((frame * 9) % 300) - 80;
	return `<defs><linearGradient id="sheen" gradientUnits="userSpaceOnUse" x1="${p - 50}" y1="${p - 50}" x2="${p + 50}" y2="${p + 50}">
<stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#9cc7ff" stop-opacity="0.28"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
<rect width="${SIZE}" height="${SIZE}" fill="url(#sheen)"/>`;
}

const BORDER_INSET = 4;
const BORDER_WIDTH = 7;

/** The point a fraction `t` of the way round the border, clockwise from the top left. */
function pointOnBorder(t) {
	const min = BORDER_INSET;
	const max = SIZE - BORDER_INSET;
	const side = max - min;
	const d = (((t % 1) + 1) % 1) * side * 4;
	if (d < side) return [min + d, min];
	if (d < side * 2) return [max, min + d - side];
	if (d < side * 3) return [max - (d - side * 2), max];
	return [min, max - (d - side * 3)];
}

/**
 * A solid border, with a glow travelling round it while something runs. Both strokes share one
 * shape; the glow is a radial gradient whose centre moves along the border.
 */
function border(id, color, glow, frame, opacity = 1) {
	const rect = (stroke) => `<rect x="${BORDER_INSET}" y="${BORDER_INSET}" width="${SIZE - BORDER_INSET * 2}" height="${SIZE - BORDER_INSET * 2}" rx="16" fill="none" stroke="${stroke}" stroke-width="${BORDER_WIDTH}"/>`;
	const parts = [`<g opacity="${opacity.toFixed(2)}">${rect(color)}</g>`];
	if (glow) {
		const [cx, cy] = pointOnBorder(frame / 40);
		parts.push(`<defs><radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="46">
<stop offset="0" stop-color="${glow}" stop-opacity="1"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs>${rect(`url(#${id})`)}`);
	}
	return parts.join("");
}

// The bottom row sits inside the border, which covers the outer 11 px.
const ROW_LEFT = 14;
const ROW_RIGHT = SIZE - 13;
const ROW_TOP = SIZE - 40;
const ICON = 20;

/** Bottom left: running subagents (Claude's spark) and background commands or monitors (an eye), each with a count. */
function activityRow(session, frame) {
	const items = [];
	if (session.subagents) items.push({ draw: (x, y) => claudeSpark(x + ICON / 2, y + ICON / 2, ICON / 2, CLAY), count: session.subagents });
	if (session.watchers) items.push({ draw: (x, y) => octicon("eye", x, y, ICON, TEAL), count: session.watchers });
	let x = ROW_LEFT;
	const opacity = (0.7 + 0.3 * breathe(frame)).toFixed(2);
	return items
		.map((item) => {
			const label = item.count > 9 ? "9+" : String(item.count);
			const svg = `<g opacity="${opacity}">${item.draw(x, ROW_TOP + 4)}<text x="${x + ICON + 2}" y="${ROW_TOP + 21}" font-size="20" font-weight="bold" fill="#fff" ${FONT}>${label}</text></g>`;
			x += ICON + 2 + label.length * 11 + 5;
			return svg;
		})
		.join("");
}

/** Which one icon a PR gets; a closed PR gets none. */
export function prKind(pr) {
	if (!pr || pr.state === "closed") return undefined;
	if (pr.state === "merged") return "merged";
	if (pr.state === "draft") return "draft";
	if (pr.checks === "failing") return "failing";
	return pr.checks === "building" ? "building" : "ready";
}

/** Bottom right: one icon for the session's latest PR. */
function prIcon(kind, frame) {
	const size = 26;
	const x = ROW_RIGHT - size;
	const y = ROW_TOP + 1;
	const color = PR_COLORS[kind];
	if (kind === "building") {
		const r = size / 2 - 1.5;
		const circumference = 2 * Math.PI * r;
		const cx = x + size / 2;
		const cy = y + size / 2;
		return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-opacity="0.25" stroke-width="3"/>
<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${(circumference * 0.3).toFixed(1)} ${circumference.toFixed(1)}" transform="rotate(${(frame * 40) % 360} ${cx} ${cy})"/>
${octicon("git-pull-request", x + 7, y + 7, 12, color)}`;
	}
	const icon = { draft: "git-pull-request-draft", ready: "git-pull-request", failing: "git-pull-request", merged: "git-merge" }[kind];
	return octicon(icon, x, y, size, color);
}

function toDataUrl(svg) {
	return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

function svg(body, bg) {
	return toDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="${bg}"/>${body}</svg>`);
}

function stateOf(session) {
	if (session.hasError) return "error";
	if (session.isWorking) return "working";
	if (session.needsAction) return "needsYou";
	if (session.isUnseen) return "unseen";
	return "idle";
}

export function renderSession(session, pr, frame) {
	const state = stateOf(session);
	const hasBackgroundWork = session.subagents > 0 || session.watchers > 0;
	const parts = [];
	let bg = INACTIVE_BACKGROUND;

	if (session.isFocused) {
		bg = ACTIVE_BACKGROUNDS[state];
		if (state === "needsYou") bg = mix("#3a2804", "#8a6010", breathe(frame, 10));
		if (state === "working") parts.push(sheen(frame));
		if (hasBackgroundWork && state !== "working") parts.push(border("ring", "#0b4f4f", TEAL, frame));
	} else if (BORDERS[state]) {
		const glow = state === "working" ? "#e6f0ff" : hasBackgroundWork ? TEAL : undefined;
		const opacity = state === "needsYou" ? 0.35 + 0.65 * breathe(frame, 10) : 1;
		parts.push(border("ring", BORDERS[state], glow, frame, opacity));
	} else if (hasBackgroundWork) {
		parts.push(border("ring", "#0b4f4f", TEAL, frame));
	}

	const kind = prKind(pr);
	const hasBottomRow = Boolean(kind) || hasBackgroundWork;
	parts.push(textBlock(wrap(session.title, 11, 3), hasBottomRow ? 58 : 72, 20, "#fff"));
	parts.push(activityRow(session, frame));
	if (kind) parts.push(prIcon(kind, frame));
	return svg(parts.join(""), bg);
}

export function renderNewSession() {
	return svg(`${octicon("plus", 48, 26, 48, CLAY)}${textBlock(["New session"], 106, 19, "#ddd")}`, "#141414");
}

export function renderText(text, bg = "#000", color = "#888") {
	return svg(textBlock(wrap(text, 11, 4), 72, 21, color), bg);
}

export const BLANK = svg("", "#000");
