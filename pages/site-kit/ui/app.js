// site-kit ui/app.js: the browser entry of a site without a bundler. Serve it beside
// alpine.esm.js (node_modules/alpinejs/dist/module.esm.js) and theme.mjs; a site with a bundler
// imports Alpine from 'alpinejs' and calls boot() itself. Add the site's own Alpine.data()
// components between the imports and boot().
import Alpine from './alpine.esm.js';
import { boot } from './theme.mjs';

boot(Alpine, window);
