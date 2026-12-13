const path = require('node:path');

process.chdir(__dirname);

import('./server/index.mjs').catch((error) => {
  console.error('Namiya startup failed:', error);
  process.exit(1);
});