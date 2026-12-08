import pkg from '../../package.json';

// Single source of truth for the version shown in the header and footer (v1.14.0).
export const APP_VERSION = pkg.version || '1.14.0';
