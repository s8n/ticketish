<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	/**
	 * Bytes shown as hex under a disclosure that says what they are and how
	 * many there are, closed until someone asks for them. `class` goes on the
	 * disclosure, for a view that sets it off the way it sets off its other
	 * entries.
	 */
	let {
		label,
		hex,
		class: className = ''
	}: { label: string; hex: string; class?: string } = $props();
</script>

<details class="hexblock {className}">
	<summary>{label} <span class="soft">({hex.length / 2} bytes)</span></summary>
	<code class="hex-block readout">{hex}</code>
</details>

<style>
	summary {
		cursor: pointer;
		font-size: 0.78rem;
		color: var(--ink-soft);
	}
</style>
