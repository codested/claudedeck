import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Claude Desktop logs a switch the moment it happens; the session files catch up 1–3 s later.
const LOG = path.join(os.homedir(), "Library/Logs/Claude/main.log");
const FOCUS_LINE = /setFocusedSession: sessionId=(\S+)/g;
const POLL_MS = 120;
// A switch logs "null" and then the new id; "null" alone means no session is on screen.
const NULL_SETTLE_MS = 400;
const TAIL_BYTES = 512 * 1024;

let focusedId; // undefined until the log has said anything
let offset = 0;
let inode;
let rest = "";
let nullTimer;

function apply(id, onChange) {
	clearTimeout(nullTimer);
	if (id === "null") {
		nullTimer = setTimeout(() => {
			if (focusedId !== null) {
				focusedId = null;
				onChange();
			}
		}, NULL_SETTLE_MS);
		return;
	}
	if (id !== focusedId) {
		focusedId = id;
		onChange();
	}
}

function readFrom(start, end) {
	const fd = fs.openSync(LOG, "r");
	try {
		const buffer = Buffer.alloc(end - start);
		fs.readSync(fd, buffer, 0, buffer.length, start);
		return buffer.toString("utf8");
	} finally {
		fs.closeSync(fd);
	}
}

function poll(onChange) {
	let stat;
	try {
		stat = fs.statSync(LOG);
	} catch {
		return;
	}
	// The log rotates to main1.log; a new file or a shorter one starts over.
	if (stat.ino !== inode || stat.size < offset) {
		inode = stat.ino;
		offset = 0;
		rest = "";
	}
	if (stat.size === offset) return;
	const firstRead = offset === 0;
	const start = firstRead ? Math.max(0, stat.size - TAIL_BYTES) : offset;
	const text = rest + readFrom(start, stat.size);
	offset = stat.size;
	const lastNewline = text.lastIndexOf("\n");
	rest = text.slice(lastNewline + 1);
	const ids = [...text.slice(0, lastNewline + 1).matchAll(FOCUS_LINE)].map((m) => m[1]);
	if (!ids.length) return;
	// On the first read only where things stand now matters, not the history before it.
	if (firstRead) {
		const last = ids.at(-1);
		focusedId = last === "null" ? null : last;
		onChange();
		return;
	}
	for (const id of ids) apply(id, onChange);
}

export function watchFocus(onChange) {
	poll(onChange);
	setInterval(() => poll(onChange), POLL_MS);
}

/** The session on screen in Claude Desktop: an id, null for none, or undefined when the log is unreadable. */
export function focusedSessionId() {
	return focusedId;
}

/** A key press opens a session; show it as open before Claude Desktop logs the switch. */
export function assumeFocused(id) {
	clearTimeout(nullTimer);
	focusedId = id;
}
