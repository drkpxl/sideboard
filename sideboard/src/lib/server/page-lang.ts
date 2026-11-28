/** A language tag safe to put in an HTML attribute: letters, digits and hyphens only, else "en". */
export function safeLangTag(tag: string): string {
	const clean = String(tag ?? '').replace(/[^A-Za-z0-9-]/g, '');
	return clean || 'en';
}
