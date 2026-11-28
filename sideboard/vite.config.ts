import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// `node sideboard/build/index.js` reads PORT and HOST from the environment.
			adapter: adapter({ out: 'build' })
		})
	],
	test: {
		environment: 'node',
		include: ['src/**/*.test.ts', 'test/**/*.test.ts']
	}
});
