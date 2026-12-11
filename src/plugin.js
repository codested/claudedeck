import streamDeck, { SingletonAction } from "@elgato/streamdeck";
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { assumeFocused, focusedSessionId, watchFocus } from "./focus.js";
import { prStatus } from "./prs.js";
import { readSessions, SESSIONS_ROOT } from "./sessions.js";
import { BLANK, renderNewSession, renderSession, renderText } from "./render.js";

const ACTION_UUID = "com.personal.claude-sessions.session";
const HTTP_PORT = Number(process.env.CLAUDE_DECK_PORT ?? 47321);
const FRAME_MS = 150;

let sessions = [];
let frame = 0;
let flash; // { text, bg, until }
const keyOverrides = new Map(); // slot index -> { text, bg, until }
const lastImage = new Map(); // action id -> data url, to skip redundant redraws

class SessionKey extends SingletonAction {
	manifestId = ACTION_UUID;

	onWillAppear(ev) {
		ev.action.setTitle("");
		render(true);
	}

	onWillDisappear(ev) {
		lastImage.delete(ev.action.id);
		render(true);
	}

	onKeyDown(ev) {
		const slot = slots().findIndex((a) => a.id === ev.action.id);
		openSlot(slot);
	}
}

const sessionKey = new SessionKey();

/** The visible keys, left to right, top to bottom. */
function slots() {
	return [...sessionKey.actions]
		.filter((a) => a.isKey() && a.coordinates)
		.sort((a, b) => a.coordinates.row - b.coordinates.row || a.coordinates.column - b.coordinates.column);
}

/**
 * Which session each key shows. The last key always starts a new session; when the sessions
 * do not fit in the others, the one before it says how many are left out.
 */
function layout(keyCount) {
	const sessionKeys = Math.max(0, keyCount - 1);
	if (sessions.length <= sessionKeys) return { shown: sessions, hidden: 0 };
	const fit = Math.max(0, sessionKeys - 1);
	return { shown: sessions.slice(0, fit), hidden: sessions.length - fit };
}

function openSlot(slot) {
	const keys = slots();
	if (slot === keys.length - 1) {
		assumeFocused(null);
		refresh();
		execFile("open", ["claude://code/new"]);
		return true;
	}
	const session = layout(keys.length).shown[slot];
	if (!session) return false;
	assumeFocused(session.id);
	refresh();
	execFile("open", [`claude://code/continue?session=${encodeURIComponent(session.id)}`]);
	return true;
}

function render(force = false) {
	const keys = slots();
	const { shown, hidden } = layout(keys.length);
	const now = Date.now();
	if (flash && flash.until <= now) flash = undefined;
	keys.forEach((action, i) => {
		let image;
		const override = keyOverrides.get(i);
		if (override && override.until && override.until <= now) keyOverrides.delete(i);
		if (flash) image = renderText(flash.text, flash.bg, "#fff");
		else if (keyOverrides.has(i)) image = renderText(override.text, override.bg, "#fff");
		else if (i === keys.length - 1) image = renderNewSession();
		else if (shown[i]) image = renderSession(shown[i], prStatus(shown[i].prs, () => render()), frame);
		else if (hidden && i === keys.length - 2) image = renderText(`+${hidden} more`);
		else image = BLANK;
		if (force || lastImage.get(action.id) !== image) {
			lastImage.set(action.id, image);
			action.setImage(image);
		}
	});
}

function refresh() {
	try {
		sessions = readSessions(focusedSessionId());
	} catch (err) {
		streamDeck.logger.error(`Reading sessions failed: ${err}`);
	}
	render();
}

// The PR badge pulses while CI runs, so the tick also covers sessions with a building PR.
setInterval(() => {
	frame++;
	render();
}, FRAME_MS);

let debounce;
try {
	fs.watch(SESSIONS_ROOT, { recursive: true }, () => {
		clearTimeout(debounce);
		debounce = setTimeout(refresh, 200);
	});
} catch (err) {
	streamDeck.logger.warn(`Watching sessions failed, polling only: ${err}`);
}
// Subagents and background tasks live outside the watched folder, and fs.watch can miss
// atomic renames, so a short poll covers both.
setInterval(refresh, 2_000);

function serveCommands() {
	const server = http.createServer((req, res) => {
		const url = new URL(req.url ?? "/", `http://127.0.0.1:${HTTP_PORT}`);
		const parts = url.pathname.split("/").filter(Boolean);
		const reply = (status, body) => {
			res.writeHead(status, { "content-type": "application/json" });
			res.end(`${JSON.stringify(body, null, 2)}\n`);
		};
		const seconds = Number(url.searchParams.get("seconds") ?? 3);
		const until = seconds > 0 ? Date.now() + seconds * 1000 : 0;

		switch (parts[0]) {
			case undefined:
			case "status": {
				const keys = slots();
				const { shown, hidden } = layout(keys.length);
				return reply(200, {
					keys: keys.length,
					hidden,
					sessions: shown.map((s, i) => ({
						key: i + 1,
						id: s.id,
						title: s.title,
						working: s.isWorking,
						focused: s.isFocused,
						unseen: s.isUnseen,
						needsAction: s.needsAction,
						subagents: s.subagents,
						watchers: s.watchers,
						pr: prStatus(s.prs, () => render()),
					})),
				});
			}
			case "refresh":
				refresh();
				return reply(200, { ok: true });
			case "open":
				return openSlot(Number(parts[1]) - 1) ? reply(200, { ok: true }) : reply(404, { error: "no session on that key" });
			case "flash":
				flash = { text: url.searchParams.get("text") ?? "", bg: url.searchParams.get("bg") ?? "#1f6feb", until: until || Date.now() + 3000 };
				render();
				return reply(200, { ok: true });
			case "key": {
				const slot = Number(parts[1]) - 1;
				if (!(slot >= 0 && slot < slots().length)) return reply(404, { error: "no such key" });
				keyOverrides.set(slot, { text: url.searchParams.get("text") ?? "", bg: url.searchParams.get("bg") ?? "#1f6feb", until });
				render();
				return reply(200, { ok: true });
			}
			case "clear":
				flash = undefined;
				keyOverrides.clear();
				render();
				return reply(200, { ok: true });
			default:
				return reply(404, { error: "unknown command", commands: ["status", "refresh", "open/<key>", "flash?text=", "key/<key>?text=&bg=&seconds=", "clear"] });
		}
	});
	server.on("error", (err) => streamDeck.logger.error(`Command server failed: ${err}`));
	server.listen(HTTP_PORT, "127.0.0.1");
}

streamDeck.actions.registerAction(sessionKey);
await streamDeck.connect();
serveCommands();
watchFocus(refresh);
refresh();
