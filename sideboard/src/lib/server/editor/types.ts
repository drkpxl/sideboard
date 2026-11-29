/** Shapes shared by the editor's modules. */

export type CandidateKind = 'weather' | 'calendar' | 'headline' | 'house';

/** One thing the model may choose to put on the wall. Never an entity id, a URL or an Act now line. */
export interface Candidate {
	/** Stable for the same input, e.g. `weather:rain` or `headline:3fa9c1`. */
	id: string;
	kind: CandidateKind;
	/** A short plain sentence the model can read. */
	text: string;
}

/** What the model is told besides the candidates. Not a candidate. */
export interface EditorContext {
	/** `en` or `es`: the language the line is written in. */
	language: string;
	/** Local date, `YYYY-MM-DD`. */
	date: string;
	weekday: string;
	/** Local time, 24 hour `HH:MM`. */
	time: string;
	/** The screen showing now: morning, evening, night or ambient. */
	screen: string;
	/** True or false when the workday sensor says, else null. */
	workday: boolean | null;
	/** The lines the board already shows as Emergency or Act now: do not repeat them. */
	already_shown: string[];
	/** The line the board is showing from the editor now, if any. */
	showing_now: string | null;
}

export interface Pick {
	id: string;
	text: string;
	minutes: number;
}

export interface Near {
	id: string;
	why: string;
}

/** A validated model answer. */
export interface Answer {
	pick: Pick | null;
	near: Near[];
	why: string;
}

/** A pick as it is logged and held: with the kind of its candidate and when it stops being worth showing. */
export interface HeldPick extends Pick {
	kind: CandidateKind;
	/** ISO 8601. */
	until: string;
}

/** One line of `editions.jsonl`: one run of the loop. */
export interface RunRecord {
	time: string;
	mode: string;
	model: string;
	skipped: boolean;
	/** Why a run was skipped: `unchanged`, `ha_offline` or `emergency`. */
	skipReason?: string;
	ms: number;
	candidates: Candidate[];
	pick: HeldPick | null;
	near: Near[];
	why: string;
	valid: boolean;
	/** Scrubbed. Present when the call or the validation failed. */
	error?: string;
}
