// The built app, used on phones, is served by the same server as the data.
export const URL = process.env.NODE_ENV === 'production' ? '' : 'http://localhost:9998';
