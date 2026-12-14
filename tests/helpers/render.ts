// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * A component rendered server side, as the text a reader would see: tags and
 * Svelte's anchor comments gone, entities decoded and white space collapsed,
 * so a test asserts on wording rather than on markup.
 */
import { render } from 'svelte/server';
import type { Component } from 'svelte';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };

/** Each outermost `<details>` element with everything inside it. */
function withoutDetails(html: string): string {
	let out = '';
	let depth = 0;
	for (const part of html.split(/(<details\b[^>]*>|<\/details>)/)) {
		if (part.startsWith('<details')) depth++;
		else if (part === '</details>') depth--;
		else if (depth === 0) out += part;
	}
	return out;
}

export function renderedText<P extends Record<string, unknown>>(
	component: Component<P>,
	props: P,
	{ dropDetails = false }: { dropDetails?: boolean } = {}
): string {
	const { body } = render(component as Component<Record<string, unknown>>, { props });
	const html = dropDetails ? withoutDetails(body) : body;
	return html
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => ENTITIES[e])
		.replace(/\s+/g, ' ')
		.trim();
}
