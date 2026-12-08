import pkg from '../../package.json';

// Single source of truth for the version shown in the header and footer (v1.12.1).
export const APP_VERSION = pkg.version || '1.12.1';
