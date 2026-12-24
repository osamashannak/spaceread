// Builds the app without the extra bundles for old browsers, to check a change quickly.
// Deploys use `npm run build`, which includes them.
import {build} from 'vite';

process.env.SKIP_LEGACY_BUNDLES = '1';
await build();
