import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  site: process.env.SITE_ORIGIN || 'https://sacredchants.org',
  base: process.env.BASE_PATH || '/',
  // Old addresses of the in-site form, now a GitHub issue form.
  redirects: {
    '/contribute/form': '/contribute/',
    '/contribute/dashboard': '/contribute/',
  },
  integrations: [mdx()],
  vite: {
    plugins: [tailwindcss()],
  },
});
