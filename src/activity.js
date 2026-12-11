import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROJECTS = path.join(os.homedir(), ".claude/projects");
const TASKS_ROOT = `/private/tmp/claude-${process.getuid?.() ?? 501}`;

// A task whose session died never reports back; after this long without output it is presumed gone.
const STALE_TASK_MS = 2 * 60 * 60_000;
const STALE_AGENT_MS = 30 * 60_000;

/** cliSessionId -> { dir } of its transcript folder, found once. */
const projectDirs = new Map();
/** transcript path -> { offset, started, finished } task id sets, read incrementally. */
const transcripts = new Map();

function findProjectDir(cliSessionId) {
	if (projectDirs.has(cliSessionId)) return projectDirs.get(cliSessionId);
	let found;
	try {
		for (const slug of fs.readdirSync(PROJECTS)) {
			if (fs.existsSync(path.join(PROJECTS, slug, `${cliSessionId}.jsonl`))) {
				found = slug;
				break;
			}
		}
	} catch {
		// No projects folder yet.
	}
	if (found) projectDirs.set(cliSessionId, found);
	return found;
}

function safeList(dir) {
	try {
		return fs.readdirSync(dir);
	} catch {
		return [];
	}
}

function countRunningSubagents(slug, cliSessionId) {
	const dir = path.join(PROJECTS, slug, cliSessionId, "subagents");
	let running = 0;
	for (const name of safeList(dir)) {
		if (!name.endsWith(".meta.json")) continue;
		try {
			const meta = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
			if (meta.finished) continue;
			const log = path.join(dir, name.replace(/\.meta\.json$/, ".jsonl"));
			const mtime = fs.statSync(fs.existsSync(log) ? log : path.join(dir, name)).mtimeMs;
			if (Date.now() - mtime < STALE_AGENT_MS) running++;
		} catch {
			// Mid-write; counted on the next pass.
		}
	}
	return running;
}

/** Task ids the transcript shows started and finished, read from where it was last left off. */
function taskIds(transcript) {
	let entry = transcripts.get(transcript);
	if (!entry) transcripts.set(transcript, (entry = { offset: 0, started: new Set(), finished: new Set(), rest: "" }));
	let size;
	try {
		size = fs.statSync(transcript).size;
	} catch {
		return entry;
	}
	if (size < entry.offset) Object.assign(entry, { offset: 0, rest: "", started: new Set(), finished: new Set() });
	if (size === entry.offset) return entry;
	const fd = fs.openSync(transcript, "r");
	try {
		const buffer = Buffer.alloc(size - entry.offset);
		fs.readSync(fd, buffer, 0, buffer.length, entry.offset);
		entry.offset = size;
		const text = entry.rest + buffer.toString("utf8");
		const lastNewline = text.lastIndexOf("\n");
		entry.rest = text.slice(lastNewline + 1);
		const complete = text.slice(0, lastNewline + 1);
		// "running in background with ID: b…" for commands, "Monitor started (task b…" for monitors.
		for (const match of complete.matchAll(/(?:with ID: |\(task )([a-z0-9]{6,20})\b/g)) entry.started.add(match[1]);
		for (const match of complete.matchAll(/<task-id>([^<]+)<\/task-id>/g)) entry.finished.add(match[1]);
	} finally {
		fs.closeSync(fd);
	}
	return entry;
}

/**
 * Background commands and monitors: every one writes tasks/<id>.output and is reported
 * finished by a task notification in the transcript. Agent tasks (ids starting with "a")
 * are left to the subagent count.
 */
function countRunningWatchers(slug, cliSessionId) {
	const dir = path.join(TASKS_ROOT, slug, cliSessionId, "tasks");
	const outputs = safeList(dir).filter((n) => n.endsWith(".output") && !n.startsWith("a"));
	if (!outputs.length) return 0;
	const { started, finished } = taskIds(path.join(PROJECTS, slug, `${cliSessionId}.jsonl`));
	let running = 0;
	for (const name of outputs) {
		const id = name.slice(0, -".output".length);
		if (!started.has(id) || finished.has(id)) continue;
		try {
			if (Date.now() - fs.statSync(path.join(dir, name)).mtimeMs < STALE_TASK_MS) running++;
		} catch {
			// Removed between list and stat.
		}
	}
	return running;
}

export function readActivity(cliSessionId) {
	if (!cliSessionId) return { subagents: 0, watchers: 0 };
	const slug = findProjectDir(cliSessionId);
	if (!slug) return { subagents: 0, watchers: 0 };
	return { subagents: countRunningSubagents(slug, cliSessionId), watchers: countRunningWatchers(slug, cliSessionId) };
}
