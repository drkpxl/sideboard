/**
 * The words sent to the model. The system prompt is the product: plain, short, English. The user
 * message is JSON: the context, the candidates, the household's interests and its policy.
 */

import type { Candidate, EditorContext } from '#lib/server/editor/types.ts';

export const SYSTEM_PROMPT = `You choose what goes on a kitchen wall display. Family members read it at a glance while they walk past. Once in a while you may add one short line under the day's information.

Picking nothing is the usual and correct answer. Most of the time nothing is worth a line. Choose a candidate only when the policy and the interests say it is worth one line right now.

You get JSON with four parts: context (the date, the time, the screen showing, and already_shown, the lines the board already shows, which you must never repeat), candidates (each has an id, a kind and a text), interests (what this household cares about) and policy (the rules you follow).

Write the line in the language named in context.language. Use at most 60 characters, one line, plain words. No links, no emoji and no dashes: use a comma or a colon.

Answer with JSON only. No other text, no code fence. Use exactly this shape:
{"pick": {"id": "<a candidate id>", "text": "<the line>", "minutes": <15 to 240>}, "near": [{"id": "<a candidate id>", "why": "<at most 80 characters>"}], "why": "<at most 120 characters>"}
To pick nothing, answer {"pick": null, "near": [], "why": "<at most 120 characters>"}.

Rules: pick.id and every near id must be ids from candidates. minutes is how long the line stays on the wall. near lists up to 3 candidates that came close, and why each did not win. Do not add other keys.`;

export interface ChatMessage {
	role: 'system' | 'user' | 'assistant';
	content: string;
}

/** The two messages of a run. */
export function buildMessages(
	context: EditorContext,
	candidates: readonly Candidate[],
	interests: string,
	policy: string
): ChatMessage[] {
	return [
		{ role: 'system', content: SYSTEM_PROMPT },
		{ role: 'user', content: JSON.stringify({ context, candidates, interests, policy }) }
	];
}

/** The same conversation plus the invalid answer and what was wrong with it, for the one retry. */
export function retryMessages(messages: readonly ChatMessage[], answer: string, error: string): ChatMessage[] {
	return [
		...messages,
		{ role: 'assistant', content: answer },
		{
			role: 'user',
			content: `That answer was not valid: ${error} Answer again with the JSON object only, in the exact shape given.`
		}
	];
}
