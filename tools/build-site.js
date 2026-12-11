#!/usr/bin/env node
// Builds the published site into dist/: node tools/build-site.js. A Lab game publishes its whole set.
'use strict';
const { join } = require('node:path');
const { siteBuilder } = require('../fables-core/build-site.js');

module.exports = siteBuilder({
  root: join(__dirname, '..'),
  bank: 'STEPFABLES_BANK',
  files: ['index.html', 'game.js', 'game.css', 'art', 'grown-ups.html', 'fables-core', 'icons'],
});

if (require.main === module) {
  const r = module.exports.buildSite(process.argv[2]);
  console.log(`dist/ built for ${r.today}.`);
}
