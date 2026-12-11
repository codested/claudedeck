import { execFile } from "node:child_process";

// Stream Deck starts plugins with a minimal PATH that lacks Homebrew.
const env = { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH ?? "/usr/bin:/bin"}` };

const OPEN_REFRESH_MS = 60_000;
const CLOSED_REFRESH_MS = 15 * 60_000;

/** url -> { status: { state, checks }, checkedAt, inFlight }: state open|draft|merged|closed, checks passing|building|failing|none */
const statuses = new Map();

function deriveStatus(pr) {
	const state = pr.state === "MERGED" ? "merged" : pr.state === "CLOSED" ? "closed" : pr.isDraft ? "draft" : "open";
	// A rerun leaves the old run in the rollup; like GitHub, only each check's latest run counts.
	const latest = new Map();
	for (const c of pr.statusCheckRollup ?? []) {
		const name = c.name ?? c.context;
		const at = Date.parse(c.completedAt || c.startedAt || c.createdAt || 0) || 0;
		if (!latest.has(name) || at >= latest.get(name).at) latest.set(name, { c, at });
	}
	const results = [...latest.values()].map(({ c }) => (c.__typename === "StatusContext" ? c.state : c.status === "COMPLETED" ? c.conclusion : "PENDING"));
	if (results.some((r) => ["FAILURE", "ERROR", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE"].includes(r))) return { state, checks: "failing" };
	if (results.some((r) => ["PENDING", "EXPECTED", "QUEUED", "IN_PROGRESS", "WAITING", "REQUESTED"].includes(r))) return { state, checks: "building" };
	return { state, checks: results.length ? "passing" : "none" };
}

function fetchStatus(url, onChange) {
	const entry = statuses.get(url) ?? {};
	entry.inFlight = true;
	statuses.set(url, entry);
	execFile("gh", ["pr", "view", url, "--json", "state,isDraft,statusCheckRollup"], { env, timeout: 20_000 }, (err, stdout) => {
		entry.inFlight = false;
		entry.checkedAt = Date.now();
		if (err) return;
		try {
			const next = deriveStatus(JSON.parse(stdout));
			if (JSON.stringify(next) !== JSON.stringify(entry.status)) {
				entry.status = next;
				onChange();
			}
		} catch {
			// Keep the previous status; the next refresh tries again.
		}
	});
}

/**
 * The status to draw for a session's PRs: the most recent PR wins, falling back to the
 * state the app recorded until gh has answered once.
 */
export function prStatus(prs, onChange) {
	if (!prs.length) return undefined;
	const pr = prs[prs.length - 1];
	const entry = statuses.get(pr.url);
	const settled = entry?.status?.state === "merged" || entry?.status?.state === "closed";
	const age = Date.now() - (entry?.checkedAt ?? 0);
	if (!entry?.inFlight && age > (settled ? CLOSED_REFRESH_MS : OPEN_REFRESH_MS)) fetchStatus(pr.url, onChange);
	const fallback = { state: pr.state === "MERGED" ? "merged" : pr.state === "CLOSED" ? "closed" : "open", checks: "none" };
	return { ...(entry?.status ?? fallback), count: prs.length, url: pr.url };
}
