import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readActivity } from "./activity.js";

export const SESSIONS_ROOT = path.join(os.homedir(), "Library/Application Support/Claude/claude-code-sessions");

// Session records are large (tool snapshots), so each file is parsed only when its mtime moves.
const cache = new Map();

function listRecordFiles(dir, depth = 0) {
	let entries;
	try {
		entries = fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		return [];
	}
	const files = [];
	for (const entry of entries) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory() && depth < 3) files.push(...listRecordFiles(full, depth + 1));
		else if (entry.isFile() && /^local_.*\.json$/.test(entry.name)) files.push(full);
	}
	return files;
}

function readRecord(file) {
	let mtimeMs;
	try {
		mtimeMs = fs.statSync(file).mtimeMs;
	} catch {
		cache.delete(file);
		return undefined;
	}
	const hit = cache.get(file);
	if (hit && hit.mtimeMs === mtimeMs) return hit.record;
	try {
		const raw = JSON.parse(fs.readFileSync(file, "utf8"));
		const record = {
			id: raw.sessionId,
			cliSessionId: raw.cliSessionId,
			// Scheduled task runs live under scheduled tasks in the app, not in its session list.
			isScheduledRun: Boolean(raw.scheduledTaskId),
			title: raw.title || "New session",
			isArchived: Boolean(raw.isArchived),
			createdAt: raw.createdAt ?? 0,
			lastFocusedAt: raw.lastFocusedAt ?? 0,
			lastTurnEdgeAt: raw.lastTurnEdgeAt ?? 0,
			isWorking: raw.turnOpenAt != null,
			// A session opened but never sent anything has no conversation to go back to.
			isEmptyDraft: !raw.completedTurns && raw.turnOpenAt == null,
			needsAction: Boolean(raw.postTurnSummary?.needs_action || raw.interruptedAwaitingPerson),
			hasError: Boolean(raw.error && (raw.errorAt ?? 0) >= (raw.lastTurnEdgeAt ?? 0)),
			prs: (raw.prs ?? []).map((pr) => ({ url: pr.url, number: pr.prNumber, repo: pr.repo, state: pr.state })),
		};
		cache.set(file, { mtimeMs, record });
		return record;
	} catch {
		// A file caught mid-write fails to parse; the last good copy stands until the next change.
		return hit?.record;
	}
}

/**
 * Live sessions in creation order, so a session keeps its key while others come and go.
 * `focusedId` comes from Claude Desktop's log; without it the most recently focused record wins.
 */
export function readSessions(focusedId) {
	const records = listRecordFiles(SESSIONS_ROOT)
		.map(readRecord)
		.filter((r) => r && r.id && !r.isArchived && !r.isScheduledRun && !r.isEmptyDraft)
		.sort((a, b) => a.createdAt - b.createdAt);

	const focused =
		focusedId !== undefined
			? records.find((r) => r.id === focusedId)
			: records.reduce((best, r) => (r.lastFocusedAt > (best?.lastFocusedAt ?? 0) ? r : best), undefined);
	return records.map((r) => ({
		...r,
		...readActivity(r.cliSessionId),
		isFocused: r === focused,
		// A turn that ended after you last looked at the session, while you were in another one.
		isUnseen: r !== focused && !r.isWorking && r.lastTurnEdgeAt > r.lastFocusedAt,
	}));
}
