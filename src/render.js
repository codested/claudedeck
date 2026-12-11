import octicons from "@primer/octicons";

const SIZE = 144;
const FONT = `font-family="Helvetica Neue, Helvetica, Arial" `;

// Each state has a resting shade and a brighter one for the session open in Claude Desktop.
const BACKGROUNDS = {
	idle: ["#1c1c1e", "#3d3d42"],
	working: ["#0d2240", "#1d4f91"],
	unseen: ["#4a3305", "#4a3305"],
	needsYou: ["#4a3305", "#4a3305"],
	error: ["#3d1414", "#6b2222"],
};

const CLAY = "#d97757";
const TEAL = "#1fb5b5";

const PR_ICONS = {
	open: { icon: "git-pull-request", color: "#3fb950" },
	draft: { icon: "git-pull-request-draft", color: "#8b949e" },
	merged: { icon: "git-merge", color: "#a371f7" },
	closed: { icon: "git-pull-request-closed", color: "#f85149" },
};

const CI_ICONS = {
	passing: { icon: "check-circle-fill", color: "#3fb950" },
	failing: { icon: "x-circle-fill", color: "#f85149" },
	building: { icon: "dot-fill", color: "#d29922" },
};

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

/** A band of light sweeping diagonally across the key while the session works. */
function sheen(frame) {
	const p = ((frame * 9) % 300) - 80;
	return `<defs><linearGradient id="sheen" gradientUnits="userSpaceOnUse" x1="${p - 50}" y1="${p - 50}" x2="${p + 50}" y2="${p + 50}">
<stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#9cc7ff" stop-opacity="0.28"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
<rect width="${SIZE}" height="${SIZE}" fill="url(#sheen)"/>`;
}

/** A solid border whose bright spot travels around the key: idle, but something it started still runs. */
function travellingBorder(frame) {
	return `<defs><linearGradient id="ring" gradientUnits="userSpaceOnUse" x1="0" y1="72" x2="144" y2="72" gradientTransform="rotate(${(frame * 15) % 360} 72 72)">
<stop offset="0" stop-color="${TEAL}" stop-opacity="0.35"/><stop offset="0.5" stop-color="#8ff5e6"/><stop offset="1" stop-color="${TEAL}" stop-opacity="0.35"/></linearGradient></defs>
<rect x="4" y="4" width="${SIZE - 8}" height="${SIZE - 8}" rx="16" fill="none" stroke="url(#ring)" stroke-width="7"/>`;
}

/** Bottom left: running subagents (Claude's spark) and background commands or monitors (an eye). */
function activityChips(session, frame) {
	const chips = [];
	if (session.subagents) chips.push({ draw: (x, y) => claudeSpark(x + 10, y + 15, 10, CLAY), count: session.subagents });
	if (session.watchers) chips.push({ draw: (x, y) => octicon("eye", x, y + 4, 22, TEAL), count: session.watchers });
	let x = 6;
	return chips
		.map((chip, i) => {
			const label = chip.count > 9 ? "9+" : String(chip.count);
			const width = 30 + label.length * 11;
			const opacity = (0.65 + 0.35 * breathe(frame + i * 4)).toFixed(2);
			const svg = `<g opacity="${opacity}"><rect x="${x}" y="${SIZE - 38}" width="${width}" height="32" rx="10" fill="#000" fill-opacity="0.45"/>
${chip.draw(x + 4, SIZE - 38)}<text x="${x + 27}" y="${SIZE - 15}" font-size="19" font-weight="bold" fill="#fff" ${FONT}>${label}</text></g>`;
			x += width + 4;
			return svg;
		})
		.join("");
}

/** Bottom right: the latest PR's GitHub icon, and its checks while it is open. */
function prIcons(pr, frame) {
	const { state, checks } = pr;
	const ci = state === "merged" || state === "closed" ? undefined : CI_ICONS[checks];
	const width = ci ? 62 : 34;
	const x = SIZE - 6 - width;
	const y = SIZE - 38;
	const icon = PR_ICONS[state] ?? PR_ICONS.open;
	const parts = [`<rect x="${x}" y="${y}" width="${width}" height="32" rx="10" fill="#000" fill-opacity="0.45"/>`, octicon(icon.icon, x + 6, y + 5, 22, icon.color)];
	if (ci) {
		const opacity = checks === "building" ? 0.45 + 0.55 * breathe(frame, 8) : 1;
		parts.push(octicon(ci.icon, x + 34, y + 5, 22, ci.color, opacity.toFixed(2)));
	}
	return parts.join("");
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
	const [rest, focused] = BACKGROUNDS[state];
	let bg = session.isFocused ? focused : rest;
	if (state === "needsYou") bg = mix(rest, "#8a6010", breathe(frame, 10));

	const parts = [];
	if (state === "working") parts.push(sheen(frame));
	if (state !== "working" && (session.subagents > 0 || session.watchers > 0)) parts.push(travellingBorder(frame));
	const hasBottomRow = pr || session.subagents || session.watchers;
	parts.push(textBlock(wrap(session.title, 11, 3), hasBottomRow ? 58 : 72, 20, "#fff"));
	parts.push(activityChips(session, frame));
	if (pr) parts.push(prIcons(pr, frame));
	return svg(parts.join(""), bg);
}

export function renderNewSession() {
	return svg(`${octicon("plus", 48, 26, 48, CLAY)}${textBlock(["New session"], 106, 19, "#ddd")}`, "#141414");
}

export function renderText(text, bg = "#000", color = "#888") {
	return svg(textBlock(wrap(text, 11, 4), 72, 21, color), bg);
}

export const BLANK = svg("", "#000");
